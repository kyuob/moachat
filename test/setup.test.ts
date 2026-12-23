import { describe, expect, test } from "bun:test";
import { KINDS, newState, owner, startServer } from "./server";

describe.each([...KINDS])("on %s", (kind) => {
  const port = kind === "Bun" ? 8821 : 8831;

  test("no page without a password of at least 4 characters", async () => {
    const server = await startServer(kind, port, "abc");
    try {
      const page = owner(server.url);
      expect((await page("session")).body).toEqual({ state: "setup" });
      expect((await page("login", { password: "abc" })).status).toBe(403);
      expect((await page("state")).status).toBe(401);
    } finally { await server.stop(); }
  }, 60_000);

  test("the password can be changed on the page, and ADMIN_PASSWORD gets the owner back in", async () => {
    const state = newState();
    let server = await startServer(kind, port + 2, "1st!", state);
    const start = async (password: string) => { await server.stop(true); server = await startServer(kind, port + 2, password, state); };
    const [phone, laptop] = [owner(server.url), owner(server.url)];
    const signIn = async (password: string) => (await owner(server.url)("login", { password })).status;
    try {
      for (const page of [phone, laptop]) expect((await page("login", { password: "1st!" })).status).toBe(200);
      const { key } = (await phone("link", { seat: "dots" })).body;

      expect((await phone("password", { current: "nope", next: "2nd!" })).body).toEqual({ error: "wrong-password" });
      expect((await phone("password", { current: "1st!", next: "2nd" })).body).toEqual({ error: "too-short" });
      expect((await owner(server.url)("password", { current: "1st!", next: "2nd!" })).status).toBe(401); // signed in people only
      expect((await phone("password", { current: "1st!", next: "2nd!" }, { origin: "https://evil.example" })).status).toBe(403);
      expect((await laptop("state")).status).toBe(200);
      expect((await phone("password", { current: "1st!", next: "2nd!" })).status).toBe(200);

      expect((await phone("state")).status).toBe(200); // this device stays in, others are signed out
      expect((await laptop("state")).status).toBe(401);
      expect([await signIn("1st!"), await signIn("2nd!")]).toEqual([401, 200]);

      await start("1st!"); // a restart changes nothing
      expect((await phone("state")).status).toBe(200);
      expect([await signIn("1st!"), await signIn("2nd!")]).toEqual([401, 200]);

      await start("3rd!"); // a new ADMIN_PASSWORD takes over
      expect((await phone("state")).status).toBe(401);
      expect([await signIn("2nd!"), await signIn("3rd!")]).toEqual([401, 200]);
      await phone("login", { password: "3rd!" });
      expect((await phone("link", { seat: "dots" })).body.key).toBe(key); // assistants stay connected throughout
    } finally { await server.stop(); }
  }, 60_000);
});
