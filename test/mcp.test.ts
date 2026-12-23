import { expect, test } from "bun:test";
import { serveMcp } from "../src/mcp";

// The rules the official clients never break, so only a direct request can check them.
const META = "io.modelcontextprotocol/";
const calls: unknown[] = [];
const board: any = {
  read: async () => ({ meeting: 1 }),
  opinion: async (...args: unknown[]) => { calls.push(args); return { ok: true }; },
  final: async () => { throw new Error("storage detail"); },
};

async function ask(body: unknown, headers: Record<string, string> = {}, method = "POST") {
  const request = new Request("https://board.example/mcp", { method, headers, ...(method === "POST" && { body: JSON.stringify(body) }) });
  const response = await serveMcp(request, body, "dots", board);
  const text = await response.text();
  const data = text.startsWith("event: message\ndata: ") ? text.slice(21) : text;
  return { status: response.status, type: response.headers.get("content-type"), ...(data && JSON.parse(data)) };
}
const older = (method: string, params?: object, version = "2025-06-18") => ask({ jsonrpc: "2.0", id: 1, method, params }, { "mcp-protocol-version": version });
function current(method: string, params: any = {}, headers: Record<string, string | null> = {}, meta: object = {}) {
  const all = { "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(params.name && { "mcp-name": params.name }), ...headers };
  const _meta = { [`${META}protocolVersion`]: "2026-07-28", [`${META}clientCapabilities`]: {}, ...meta };
  return ask({ jsonrpc: "2.0", id: "a", method, params: { ...params, _meta } }, Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null)) as Record<string, string>);
}

test("older clients: handshake picks a version both know", async () => {
  for (const [asked, given] of [["2025-06-18", "2025-06-18"], ["2024-11-05", "2024-11-05"], ["2026-07-28", "2025-11-25"], [undefined, "2025-11-25"]]) {
    expect((await ask({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: asked } })).result.protocolVersion).toBe(given);
  }
  expect(await ask({ jsonrpc: "2.0", method: "notifications/initialized" })).toEqual({ status: 202, type: null });
  expect(await older("ping")).toMatchObject({ status: 200, type: "text/event-stream", id: 1, result: {} });
  expect((await older("tools/list")).result.tools).toHaveLength(3);
  expect(await older("tools/list", {}, "1999-01-01")).toMatchObject({ status: 400 });
  expect(await older("resources/list")).toMatchObject({ status: 200, error: { code: -32601 } });
});

test("current clients: every request describes itself, and headers must agree with the body", async () => {
  const read = { name: "read_board", arguments: {} };
  expect(await current("server/discover")).toMatchObject({ status: 200, type: expect.stringContaining("application/json"), result: { resultType: "complete", supportedVersions: ["2026-07-28"] } });
  expect(await current("tools/call", read)).toMatchObject({ status: 200, id: "a", result: { resultType: "complete", isError: false } });
  expect(await current("tools/call", read, { "mcp-name": `=?base64?${btoa("read_board")}?=` })).toMatchObject({ status: 200 });
  for (const headers of [{ "mcp-method": "tools/list" }, { "mcp-method": null }, { "mcp-name": "post_final" }, { "mcp-protocol-version": null }, { "mcp-protocol-version": "2025-06-18" }]) {
    expect(await current("tools/call", read, headers)).toMatchObject({ status: 400, error: { code: -32020 } });
  }
  expect(await current("tools/list", {}, { "mcp-protocol-version": "2027-01-01" }, { [`${META}protocolVersion`]: "2027-01-01" }))
    .toMatchObject({ status: 400, error: { code: -32022, data: { supported: ["2026-07-28"], requested: "2027-01-01" } } });
  expect(await older("tools/list", {}, "2026-07-28")).toMatchObject({ status: 400, error: { code: -32602 } });
  expect(await current("tools/list", {}, {}, { [`${META}clientCapabilities`]: undefined })).toMatchObject({ status: 400, error: { code: -32602 } });
  for (const method of ["initialize", "ping", "subscriptions/listen"]) expect(await current(method)).toMatchObject({ status: 404, error: { code: -32601 } });
});

test("bad input never reaches the board, and a fault says nothing about its cause", async () => {
  const post = (args: object) => older("tools/call", { name: "post_opinion", arguments: args });
  const fine = { meeting: 1, stance: " 김밥 ", reasons: ["이유"], confidence: 80 };
  for (const bad of [{}, { ...fine, confidence: 0.9 }, { ...fine, reasons: [] }, { ...fine, stance: " " }, { ...fine, meeting: "1" }]) expect((await post(bad)).result.isError).toBe(true);
  expect(calls).toEqual([]);
  expect((await post({ ...fine, who: "duet" })).result.isError).toBe(false);
  expect(calls).toEqual([["dots", 1, { stance: "김밥", reasons: ["이유"], confidence: 80 }]]);

  expect(await older("tools/call", { name: "nope" })).toMatchObject({ status: 200, error: { code: -32602 } });
  for (const body of [undefined, null, [], {}, "x", { jsonrpc: "2.0", id: null, method: "ping" }, { jsonrpc: "2.0", id: 1, result: {} }]) expect((await ask(body)).status).toBe(400);
  for (const method of ["GET", "DELETE", "OPTIONS"]) expect((await ask(undefined, {}, method)).status).toBe(405);
  const log = console.error; console.error = () => {};
  const fault = await older("tools/call", { name: "post_final", arguments: { meeting: 1, choice: "x", changed: false, why: "y" } });
  console.error = log;
  expect(fault).toMatchObject({ status: 500, error: { code: -32603 } });
  expect(JSON.stringify(fault)).not.toContain("storage detail");
});
