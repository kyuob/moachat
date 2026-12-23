export const SEATS = ["dots", "duet", "muse", "gemini"] as const;
export type Seat = (typeof SEATS)[number];
export type Opinion = { stance: string; reasons: string[]; risk?: string; confidence: number };
export type Final = { choice: string; changed: boolean; why: string };
export type Result = Record<string, unknown> & { error?: string };
type Meeting = {
  id: number; agenda: string; constraints: string; seats: string; status: "open" | "decided" | "folded";
  decision: string | null; opened_at: number; closed_at: number | null;
};
type Row = { who: Seat; opinion: string; final: string | null };

/** The little of a database that this file needs, so it runs on Cloudflare and on an ordinary server alike. */
export interface Sql { exec(query: string, ...values: (string | number | null)[]): { toArray(): any[] } }
/** The board as its callers see it: possibly on another machine, so every answer is a promise. */
export type Remote<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never };

export const MIN_PASSWORD = 4;
const SESSION_MS = 30 * 24 * 60 * 60_000;
// Passwords may be short, so guessing has to be slow: per network, and for everyone together.
const NETWORK_FAILS = { max: 10, window: 10 * 60_000 };
const ALL_FAILS = { max: 100, window: 24 * 60 * 60_000 };
type Fails = { count: number; since: number };
type Saved = { salt: string; hash: string; rounds?: number };
const ROUNDS = 10_000; // a sign-in checks up to three hashes and has to fit in the free plan's 10 ms

const encoder = new TextEncoder();
const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const newToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** Compares without revealing, through timing, how much of a guess was right. */
async function same(given: string, expected: string) {
  const [a, b] = (await Promise.all([given, expected].map((text) => crypto.subtle.digest("SHA-256", encoder.encode(text))))).map((sum) => new Uint8Array(sum));
  return a!.reduce((different, byte, i) => different | (byte ^ b![i]!), 0) === 0;
}
async function slowHash(password: string, salt: string, rounds: number) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  return base64url(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations: rounds }, key, 256));
}
async function save(password: string): Promise<Saved> {
  const salt = newToken();
  return { salt, hash: await slowHash(password, salt, ROUNDS), rounds: ROUNDS };
}
const matches = async (password: string, saved: Saved) => same(await slowHash(password, saved.salt, saved.rounds ?? 100_000), saved.hash); // the first boards did not save the number

/** One home usually holds a whole /64 of IPv6 addresses, so those count as one. */
function network(address: string) {
  if (!address.includes(":") || address.includes(".")) return address;
  return [...address.split("::")[0]!.split(":"), "0", "0", "0", "0"].slice(0, 4).join(":");
}
const recent = (fails: Fails | undefined, window: number): Fails => fails && Date.now() - fails.since < window ? fails : { count: 0, since: Date.now() };

/** The whole board: sign-in, seats, meetings and opinions. A caller's seat always comes from its secret, never from tool input. */
export class Board {
  private fails = new Map<string, Fails>();
  private settling?: { admin: string; done: Promise<void> };

  constructor(private sql: Sql) {
    for (const table of [
      "seats (id TEXT PRIMARY KEY, token TEXT NOT NULL, connected_at INTEGER, last_seen INTEGER)",
      `meetings (id INTEGER PRIMARY KEY AUTOINCREMENT, agenda TEXT NOT NULL, constraints TEXT NOT NULL,
        seats TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', decision TEXT, opened_at INTEGER NOT NULL, closed_at INTEGER)`,
      "rows (meeting INTEGER NOT NULL, who TEXT NOT NULL, opinion TEXT NOT NULL, final TEXT, PRIMARY KEY (meeting, who))",
      "settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)",
    ]) sql.exec(`CREATE TABLE IF NOT EXISTS ${table}`);
    for (const seat of SEATS) sql.exec("INSERT OR IGNORE INTO seats (id, token) VALUES (?, ?)", seat, newToken());
  }

  // --- the owner's sign-in. `admin` is ADMIN_PASSWORD, set where the server is set up ---

  private get<T>(name: string): T | undefined {
    const row = this.sql.exec("SELECT value FROM settings WHERE name = ?", name).toArray()[0];
    return row && JSON.parse(row.value);
  }
  /** Checks a password, and saves it again if it was saved with another number of rounds. */
  private async check(name: "admin" | "password", given: string) {
    const saved = this.get<Saved>(name);
    if (!saved || !await matches(given, saved)) return false;
    if (saved.rounds !== ROUNDS) {
      const again = await save(given);
      if (this.get<Saved>(name)?.hash === saved.hash) this.set(name, again); // unless it was changed meanwhile
    }
    return true;
  }
  private set(name: string, value: unknown) {
    this.sql.exec("INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", name, JSON.stringify(value));
  }

  /** ADMIN_PASSWORD is the first password. Setting a new one replaces a password chosen on the page, so the owner can always get back in. */
  private settle(admin: string) {
    if (this.settling?.admin !== admin) {
      const done = (async () => {
        if (await this.check("admin", admin)) return;
        const saved = await save(admin);
        this.set("admin", saved);
        this.sql.exec("DELETE FROM settings WHERE name IN ('password', 'fails')");
        this.fails.clear();
        this.set("session", newToken()); // signs everyone out
      })();
      this.settling = { admin, done };
      done.catch(() => { this.settling = undefined; });
    }
    return this.settling!.done;
  }

  private async sign(until: string) {
    const key = await crypto.subtle.importKey("raw", encoder.encode(this.get<string>("session")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return base64url(await crypto.subtle.sign("HMAC", key, encoder.encode(until)));
  }
  private async newSession() {
    const until = String(Date.now() + SESSION_MS);
    return `${until}.${await this.sign(until)}`;
  }
  async signedIn(session: string, admin: string) {
    const [until, signature] = session.split(".");
    if (!until || !signature || !(Number(until) > Date.now())) return false;
    await this.settle(admin);
    return same(signature, await this.sign(until));
  }

  /** Counts the try before checking it, so many guesses sent at once are not free. */
  private async wrong(given: string, address: string): Promise<string | undefined> {
    const from = network(address);
    const near = recent(this.fails.get(from), NETWORK_FAILS.window);
    const all = recent(this.get("fails"), ALL_FAILS.window);
    if (near.count >= NETWORK_FAILS.max) return "too-many-tries";
    if (all.count >= ALL_FAILS.max) return "locked";
    if (this.fails.size > 1000) this.fails.clear();
    near.count++;
    this.fails.set(from, near);
    this.set("fails", { ...all, count: all.count + 1 });
    if (!await this.check(this.get("password") ? "password" : "admin", given)) return "wrong-password";
    near.count--;
    const now = this.get<Fails>("fails");
    if (now) this.set("fails", { ...now, count: Math.max(0, now.count - 1) });
  }
  async signIn(given: string, admin: string, address: string): Promise<{ error?: string; session?: string }> {
    await this.settle(admin);
    const error = await this.wrong(given, address);
    return error ? { error } : { session: await this.newSession() };
  }
  /** Signs out every other device. The one that asked gets a new session. */
  async changePassword(current: string, next: string, admin: string, address: string): Promise<{ error?: string; session?: string }> {
    if (next.length < MIN_PASSWORD) return { error: "too-short" };
    await this.settle(admin);
    const error = await this.wrong(current, address);
    if (error) return { error };
    this.set("password", await save(next));
    this.set("session", newToken());
    return { session: await this.newSession() };
  }

  // --- seats ---

  /** Returns the seat a secret belongs to. `active` marks real use, which the page shows as "connected". */
  async enter(token: string, active: boolean): Promise<Seat | null> {
    let found: Seat | null = null;
    for (const seat of this.sql.exec("SELECT id, token FROM seats").toArray()) if (await same(token, seat.token)) found = seat.id;
    if (found && active) {
      const now = Date.now();
      this.sql.exec("UPDATE seats SET connected_at = COALESCE(connected_at, ?), last_seen = ? WHERE id = ?", now, now, found);
    }
    return found;
  }

  token(seat: Seat): string {
    return this.sql.exec("SELECT token FROM seats WHERE id = ?", seat).toArray()[0].token;
  }

  /** The old address stops working at once. */
  rotate(seat: Seat) {
    this.sql.exec("UPDATE seats SET token = ?, connected_at = NULL, last_seen = NULL WHERE id = ?", newToken(), seat);
  }

  // --- reading ---

  private latest(): Meeting | undefined {
    return this.sql.exec("SELECT * FROM meetings ORDER BY id DESC LIMIT 1").toArray()[0];
  }
  private rows(meeting: number): Row[] {
    return this.sql.exec("SELECT who, opinion, final FROM rows WHERE meeting = ? ORDER BY rowid", meeting).toArray();
  }
  private show(row: Row) {
    return { who: row.who, ...JSON.parse(row.opinion), ...(row.final && { final: JSON.parse(row.final) }) };
  }
  private waiting(meeting: Meeting, rows: Row[]): Seat[] {
    return JSON.parse(meeting.seats).filter((seat: Seat) => !rows.some((row) => row.who === seat));
  }
  private full(meeting: Meeting) {
    const rows = this.rows(meeting.id);
    return {
      id: meeting.id, agenda: meeting.agenda, constraints: JSON.parse(meeting.constraints), seats: JSON.parse(meeting.seats),
      status: meeting.status, decision: meeting.decision, openedAt: meeting.opened_at, closedAt: meeting.closed_at,
      waiting: this.waiting(meeting, rows), rows: rows.map((row) => this.show(row)),
    };
  }

  /** What the owner's page shows. */
  state() {
    const meeting = this.latest();
    const closed: { id: number; agenda: string; status: string; decision: string | null; closedAt: number }[] = this.sql.exec(
      "SELECT id, agenda, status, decision, closed_at AS closedAt FROM meetings WHERE status != 'open' ORDER BY id DESC LIMIT 30").toArray();
    return {
      seats: (this.sql.exec("SELECT id, connected_at AS connectedAt, last_seen AS lastSeen FROM seats").toArray() as
        { id: Seat; connectedAt: number | null; lastSeen: number | null }[]).sort((a, b) => SEATS.indexOf(a.id) - SEATS.indexOf(b.id)),
      meeting: meeting?.status === "open" ? this.full(meeting) : null,
      history: closed,
    };
  }
  meeting(id: number) {
    const meeting: Meeting | undefined = this.sql.exec("SELECT * FROM meetings WHERE id = ?", id).toArray()[0];
    return meeting ? this.full(meeting) : null;
  }

  /** What an assistant sees: others stay hidden until it has posted its own opinion. */
  read(who: Seat): Result {
    const meeting = this.latest();
    if (!meeting) return { status: "none", next: "No meeting yet. Tell the user." };
    const rows = this.rows(meeting.id);
    const mine = rows.find((row) => row.who === who);
    const others = rows.filter((row) => row.who !== who);
    const open = meeting.status === "open";
    const waiting = this.waiting(meeting, rows);
    return {
      meeting: meeting.id, status: meeting.status, agenda: meeting.agenda, constraints: JSON.parse(meeting.constraints),
      ...(meeting.decision && { decision: meeting.decision }),
      you: who, waiting,
      ...(mine && { mine: this.show(mine) }),
      others: mine || !open ? others.map((row) => this.show(row)) : others.map((row) => ({ who: row.who, hidden: true })),
      next: !open ? "Closed. Nothing to post."
        : !mine ? "Post your own view with post_opinion. Others stay hidden until you do."
        : waiting.length && !mine.final ? `Posted. ${waiting.join(", ")} not in yet: tell the user, and use post_final once everyone has posted.`
        : !mine.final ? "Compare with the others, then use post_final."
        : "Done. Summarise agreements, conflicts and a recommendation for the user if asked.",
    };
  }

  // --- writing ---

  private own(who: Seat, id: number): { error: string } | { meeting: Meeting; rows: Row[]; mine?: Row } {
    const meeting = this.latest();
    if (!meeting || meeting.id !== id) return { error: `Meeting ${id} is not the current one. Call read_board first.` };
    if (meeting.status !== "open") return { error: `Meeting ${id} is closed.` };
    const rows = this.rows(id);
    return { meeting, rows, mine: rows.find((row) => row.who === who) };
  }

  opinion(who: Seat, id: number, opinion: Opinion): Result {
    const now = this.own(who, id);
    if ("error" in now) return now;
    const value = JSON.stringify(opinion);
    // A retry of the same post is fine; changing it after others may be visible is not.
    if (now.mine && now.mine.opinion !== value) return { error: "Your first opinion is already posted and locked. Use post_final to change your mind." };
    if (!now.mine) this.sql.exec("INSERT INTO rows (meeting, who, opinion) VALUES (?, ?, ?)", id, who, value);
    return { ok: true, waiting: this.waiting(now.meeting, now.rows).filter((seat) => seat !== who) };
  }

  final(who: Seat, id: number, final: Final, skipWaiting: boolean): Result {
    const now = this.own(who, id);
    if ("error" in now) return now;
    if (!now.mine) return { error: "Post your first opinion with post_opinion before post_final." };
    const waiting = this.waiting(now.meeting, now.rows);
    if (waiting.length && !skipWaiting) return { error: `Not everyone has posted yet: ${waiting.join(", ")}. Tell the user and try again later.` };
    if (now.rows.length < 2) return { error: "Nobody else has posted yet, so there is nothing to compare." };
    this.sql.exec("UPDATE rows SET final = ? WHERE meeting = ? AND who = ?", JSON.stringify(final), id, who);
    return { ok: true };
  }

  open(agenda: string, constraints: string[], seats: Seat[]): { error?: string } {
    if (this.latest()?.status === "open") return { error: "A meeting is already open." };
    this.sql.exec("INSERT INTO meetings (agenda, constraints, seats, opened_at) VALUES (?, ?, ?, ?)",
      agenda, JSON.stringify(constraints), JSON.stringify(seats), Date.now());
    return {};
  }

  close(id: number, decision?: string): { error?: string } {
    const meeting = this.latest();
    if (meeting?.id !== id || meeting.status !== "open") return { error: "This meeting is already closed." };
    this.sql.exec("UPDATE meetings SET status = ?, decision = ?, closed_at = ? WHERE id = ?",
      decision ? "decided" : "folded", decision ?? null, Date.now(), id);
    return {};
  }
}
