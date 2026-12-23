import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as OldTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { KINDS, owner, PASSWORD, startServer } from "./server";

let server: Awaited<ReturnType<typeof startServer>>;
let page: ReturnType<typeof owner>;
type Caller = (name: string, args?: object) => Promise<any>;
const link: Record<string, { url: string; key: string }> = {};
const info = { name: "test", version: "1" };
const opinion = (stance: string) => ({ stance, reasons: ["이유 하나"], confidence: 70 });
const why = { changed: false, why: "x" };

async function connect(where: { url: string } | { key: string }, old = false): Promise<Caller> {
  const url = new URL("url" in where ? where.url : `${server.url}/mcp`);
  const options = "key" in where ? { requestInit: { headers: { authorization: `Bearer ${where.key}` } } } : {};
  const client: any = old ? new OldClient(info) : new Client(info, { versionNegotiation: { mode: "auto" } });
  await client.connect(old ? new OldTransport(url, options) : new StreamableHTTPClientTransport(url, options));
  expect((await client.listTools()).tools.map((tool: any) => tool.name)).toEqual(["read_board", "post_opinion", "post_final"]);
  return async (name, args = {}) => {
    const { content } = await client.callTool({ name, arguments: args });
    try { return JSON.parse(content[0].text); } catch { return { error: content[0].text }; }
  };
}
const seatsOn = async () => (await page("state")).body.seats.filter((seat: any) => seat.connectedAt).map((seat: any) => seat.id);

describe.each([...KINDS])("on %s", (kind) => {
beforeAll(async () => {
  server = await startServer(kind, kind === "Bun" ? 8797 : 8799);
  page = owner(server.url);
}, 60_000);
afterAll(() => server?.stop());

test("the page stays shut without the password", async () => {
  expect((await page("session")).body).toEqual({ state: "out" });
  for (const action of ["state", "meeting/1"]) expect((await page(action)).status).toBe(401);
  for (const [action, body] of Object.entries({ link: { seat: "dots" }, rotate: { seat: "dots" }, close: { id: 1 }, open: { agenda: "x", constraints: [], seats: ["dots", "duet"] } })) {
    expect((await page(action, body)).status).toBe(401);
  }
  expect((await page("login", { password: "wrong" })).status).toBe(401);
  // Another site cannot act for the owner, and a made-up or altered cookie does not work.
  expect((await page("login", { password: PASSWORD }, { origin: "https://evil.example" })).status).toBe(403);
  const later = Date.now() + 60_000;
  for (const cookie of [`__Host-moachat=${later}.AAAA`, "__Host-moachat=x", `__Host-moachat=${later}.`]) {
    expect((await fetch(`${server.url}/api/state`, { headers: { cookie } })).status).toBe(401);
  }
  const signed = await page("login", { password: PASSWORD });
  expect(signed.status).toBe(200);
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"]) expect(signed.setCookie).toContain(flag);
  const [until, signature] = signed.setCookie!.split(";")[0]!.split("=").slice(1).join("=").split(".");
  expect((await fetch(`${server.url}/api/state`, { headers: { cookie: `__Host-moachat=${Number(until) + 1}.${signature}` } })).status).toBe(401);
  expect((await page("session")).body).toEqual({ state: "in" });
});

test("each seat connects with its own address or key, and shows as connected", async () => {
  expect(await seatsOn()).toEqual([]);
  expect(JSON.stringify((await page("state")).body)).not.toMatch(/[\w-]{43}/); // no secrets unless asked for
  for (const seat of ["dots", "duet", "muse", "gemini"]) link[seat] = (await page("link", { seat })).body;
  expect(new Set(Object.values(link).map((item) => item.key)).size).toBe(4);
  const wrong = "x".repeat(43);
  const post = (path: string, token?: string) => fetch(server.url + path, { method: "POST", body: "{}", headers: token ? { authorization: `Bearer ${token}` } : {} }).then((r) => r.status);
  expect(await post("/mcp")).toBe(401);
  expect(await post("/mcp", wrong)).toBe(401);
  expect(await post(`/mcp/${wrong}`)).toBe(404);
  expect(await post("/mcp", PASSWORD)).toBe(401);
  expect(await seatsOn()).toEqual([]);
  await connect({ url: link.duet!.url }, true);
  expect(await seatsOn()).toEqual(["duet"]);
  expect((await page("link", { seat: "nobody" })).status).toBe(400);
});

test("a full meeting: blind first round, own row only, final round, decision", async () => {
  // Current protocol and the 2025 handshake; secret in the address and as a key.
  const dots = await connect({ url: link.dots!.url });
  const duet = await connect({ url: link.duet!.url }, true);
  const muse = await connect({ key: link.muse!.key }, true);
  const gemini = await connect({ key: link.gemini!.key });
  expect(await seatsOn()).toEqual(["dots", "duet", "muse", "gemini"]);
  expect(await dots("read_board")).toMatchObject({ status: "none" });

  const agenda = { agenda: "점심 메뉴는?", constraints: ["1만원 이하"], seats: ["dots", "duet", "muse"] };
  expect((await page("open", { ...agenda, seats: ["dots"] })).status).toBe(400);
  expect((await page("open", agenda)).status).toBe(200);
  expect((await page("open", agenda)).status).toBe(409);
  const { meeting } = await dots("read_board");

  expect((await dots("post_final", { meeting, choice: "김밥", ...why })).error).toContain("first opinion");
  // The extra "who" must not let duet write someone else's row.
  expect(await duet("post_opinion", { meeting, ...opinion("국밥"), who: "dots" })).toEqual({ ok: true, waiting: ["dots", "muse"] });
  const before = await dots("read_board");
  expect(before).toMatchObject({ you: "dots", agenda: "점심 메뉴는?", constraints: ["1만원 이하"], others: [{ who: "duet", hidden: true }] });
  expect(JSON.stringify(before)).not.toContain("국밥");
  expect((await page("state")).body.meeting.rows[0]).toMatchObject({ who: "duet", stance: "국밥" });

  expect(await dots("post_opinion", { meeting, ...opinion("김밥") })).toEqual({ ok: true, waiting: ["muse"] });
  expect(await dots("post_opinion", { meeting, ...opinion("김밥") })).toMatchObject({ ok: true });
  expect((await dots("post_opinion", { meeting, ...opinion("국밥") })).error).toContain("locked");
  expect((await dots("read_board")).others).toEqual([{ who: "duet", ...opinion("국밥") }]);

  // muse is still missing: no final yet, unless the user says to go on.
  expect((await dots("post_final", { meeting, choice: "김밥", ...why })).error).toContain("muse");
  expect(await duet("post_final", { meeting, choice: "국밥", ...why, skip_waiting: true })).toEqual({ ok: true });
  await muse("post_opinion", { meeting, ...opinion("비빔밥") });
  expect(await dots("post_final", { meeting, choice: "국밥", changed: true, why: "duet의 이유" })).toEqual({ ok: true });
  // A connected seat that was not invited may still add its view.
  expect(await gemini("post_opinion", { meeting, ...opinion("라면") })).toEqual({ ok: true, waiting: [] });

  expect((await page("close", { id: meeting + 1, decision: "국밥" })).status).toBe(409);
  expect((await page("close", { id: meeting, decision: "국밥" })).status).toBe(200);
  expect(await muse("read_board")).toMatchObject({ status: "decided", decision: "국밥" });
  expect((await muse("post_final", { meeting, choice: "x", ...why })).error).toContain("closed");
  expect((await page("state")).body).toMatchObject({ meeting: null, history: [{ id: meeting, decision: "국밥", status: "decided" }] });
  expect((await page(`meeting/${meeting}`)).body.rows).toHaveLength(4);
});

test("rejects oversized, malformed and stale posts", async () => {
  await page("open", { agenda: "두 번째 안건", constraints: [], seats: ["dots", "duet"] });
  const dots = await connect({ url: link.dots!.url });
  const { meeting } = await dots("read_board");
  expect((await dots("post_opinion", { meeting, ...opinion("가".repeat(121)) })).error).toBeString();
  expect((await dots("post_opinion", { meeting, ...opinion("좋음"), confidence: 0.9 })).error).toBeString();
  expect((await dots("post_opinion", { meeting: meeting - 1, ...opinion("좋음") })).error).toContain("read_board");
  expect((await dots("read_board")).mine).toBeUndefined();
  expect((await fetch(link.dots!.url, { method: "POST", body: "x".repeat(17_000) })).status).toBe(413);
  expect((await page("open", { agenda: "가".repeat(1001), constraints: [], seats: ["dots", "duet"] })).status).toBe(400);
  await page("close", { id: meeting });
  expect((await dots("read_board")).status).toBe("folded");
});

test("a new address cuts off the old one at once", async () => {
  const old = link.gemini!;
  expect((await page("rotate", { seat: "gemini" })).status).toBe(200);
  expect(await seatsOn()).toEqual(["dots", "duet", "muse"]);
  expect((await fetch(old.url, { method: "POST", body: "{}" })).status).toBe(404);
  const fresh = (await page("link", { seat: "gemini" })).body;
  expect(fresh.key).not.toBe(old.key);
  await connect({ url: fresh.url });
  expect(await seatsOn()).toContain("gemini");
});

test("files are served with the safety headers", async () => {
  const home = await fetch(server.url);
  expect(home.headers.get("content-security-policy")).toContain("script-src 'self'");
  expect(home.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  for (const file of ["app.js", "text.js", "app.css", "avatars/dots.webp", "art/meeting.webp"]) expect((await fetch(`${server.url}/${file}`)).status).toBe(200);
  expect((await fetch(`${server.url}/nothing`)).status).toBe(404);
});

test("guessing the password is stopped, even with the right one after", async () => {
  const stranger = owner(server.url);
  const tries = [];
  for (let i = 0; i < 12; i++) tries.push((await stranger("login", { password: `guess ${i}` })).status);
  expect(tries.at(-1)).toBe(429);
  expect((await stranger("login", { password: PASSWORD })).status).toBe(429);
  expect((await page("session")).body).toEqual({ state: "in" }); // the signed-in owner is not affected
  await page("logout", {});
  expect((await page("state")).status).toBe(401);
});
});
