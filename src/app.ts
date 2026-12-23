import * as z from "zod";
import { type Board, MIN_PASSWORD, type Remote, SEATS } from "./board";
import { line, serveMcp } from "./mcp";

/** What differs between servers. `admin` is ADMIN_PASSWORD, and `address` is where the request came from. */
export interface Host { board: Remote<Board>; admin: string | undefined; address: string }

const MAX_BODY = 16_384;
const COOKIE = "__Host-moachat";
const COOKIE_SECONDS = 30 * 24 * 60 * 60;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const cookie = (value: string, seconds = COOKIE_SECONDS) =>
  ({ "set-cookie": `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict` });
const refused: Record<string, number> = { "wrong-password": 401, "too-many-tries": 429, locked: 429, "too-short": 400 };

// --- the page's API ---

const seat = z.enum(SEATS);
const password = z.string().max(500);
const inputs = {
  login: z.object({ password }),
  logout: z.object({}),
  password: z.object({ current: password, next: password }),
  link: z.object({ seat }),
  rotate: z.object({ seat }),
  open: z.object({ agenda: line(1000), constraints: z.array(line(200)).max(5), seats: z.array(seat).min(2).max(SEATS.length) }),
  close: z.object({ id: z.int(), decision: line(300).optional() }),
};

async function api(request: Request, url: URL, { board, admin, address }: Host): Promise<Response> {
  const action = url.pathname.slice("/api/".length);
  const ready = admin !== undefined && admin.length >= MIN_PASSWORD;
  const session = request.headers.get("cookie")?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const signedIn = async () => ready && !!session && board.signedIn(session, admin);

  if (request.method === "GET") {
    if (action === "session") return json({ state: !ready ? "setup" : await signedIn() ? "in" : "out" });
    if (!await signedIn()) return json({ error: "signed-out" }, 401);
    if (action === "state") return json(await board.state());
    const id = action.match(/^meeting\/(\d{1,9})$/)?.[1];
    const found = id && await board.meeting(Number(id));
    return found ? json(found) : json({ error: "not-found" }, 404);
  }

  if (request.method !== "POST" || !Object.hasOwn(inputs, action)) return json({ error: "not-found" }, 404);
  // Only this page may act: other sites cannot send this Origin, and SameSite keeps the cookie from them.
  if (request.headers.get("origin") !== url.origin) return json({ error: "wrong-origin" }, 403);
  if (!ready) return json({ error: "setup" }, 403);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: "too-large" }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad-input" }, 400); }
  const parse = <T extends z.ZodType>(schema: T) => schema.safeParse(body);
  const enter = ({ error, session }: { error?: string; session?: string }) =>
    session ? json({ ok: true }, 200, cookie(session)) : json({ error }, refused[error!] ?? 400);

  if (action === "login") {
    const input = parse(inputs.login);
    return input.success ? enter(await board.signIn(input.data.password, admin, address)) : json({ error: "bad-input" }, 400);
  }
  if (action === "logout") return json({ ok: true }, 200, cookie("", 0));
  if (!await signedIn()) return json({ error: "signed-out" }, 401);

  if (action === "password") {
    const input = parse(inputs.password);
    return input.success ? enter(await board.changePassword(input.data.current, input.data.next, admin, address)) : json({ error: "bad-input" }, 400);
  }
  if (action === "link") {
    const input = parse(inputs.link);
    if (!input.success) return json({ error: "bad-input" }, 400);
    const token = await board.token(input.data.seat);
    return json({ url: `${url.origin}/mcp/${token}`, key: token });
  }
  if (action === "rotate") {
    const input = parse(inputs.rotate);
    if (!input.success) return json({ error: "bad-input" }, 400);
    await board.rotate(input.data.seat);
    return json({ ok: true });
  }
  if (action === "open") {
    const input = parse(inputs.open);
    if (!input.success) return json({ error: "bad-input" }, 400);
    const result = await board.open(input.data.agenda, input.data.constraints, [...new Set(input.data.seats)]);
    return json(result.error ? result : { ok: true }, result.error ? 409 : 200);
  }
  const input = parse(inputs.close);
  if (!input.success) return json({ error: "bad-input" }, 400);
  const result = await board.close(input.data.id, input.data.decision);
  return json(result.error ? result : { ok: true }, result.error ? 409 : 200);
}

/** Everything except the files in public/. `url` is the address people use, which a proxy may have changed in `request`. */
export async function handle(request: Request, url: URL, host: Host): Promise<Response> {
  if (url.pathname.startsWith("/api/")) return api(request, url, host);

  // Assistants bring their secret in the address, or as a bearer key.
  const inUrl = url.pathname.match(/^\/mcp\/([\w-]{43})$/)?.[1];
  if (url.pathname !== "/mcp" && !inUrl) return new Response("Not found", { status: 404 });
  const token = inUrl ?? request.headers.get("authorization")?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  const raw = request.method === "POST" ? await request.text() : "";
  if (raw.length > MAX_BODY) return new Response("Too large", { status: 413 });
  let message: any;
  try { message = JSON.parse(raw); } catch { /* serveMcp answers with a parse error */ }
  const who = token ? await host.board.enter(token, String(message?.method).startsWith("tools/")) : null;
  if (!who) return inUrl ? new Response("Not found", { status: 404 }) : new Response("Unauthorized", { status: 401 });
  return serveMcp(request, message, who, host.board);
}
