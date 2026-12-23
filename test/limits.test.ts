import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { pbkdf2Sync } from "node:crypto";
import { Board } from "../src/board";

function newBoard(db = new Database(":memory:")) {
  return new Board({ exec: (query, ...values) => { const rows = db.query(query).all(...values); return { toArray: () => rows }; } });
}

test("changing address does not allow endless guessing", async () => {
  const board = newBoard();
  const { session } = await board.signIn("1234", "1234", "198.51.100.1");
  const guesses = await Promise.all(Array.from({ length: 120 }, (_, i) => board.signIn(`guess ${i}`, "1234", `203.0.113.${i}`))); // all at once
  expect(guesses.filter(({ error }) => error === "wrong-password")).toHaveLength(100);
  expect(guesses.filter(({ error }) => error === "locked")).toHaveLength(20);
  expect(await board.signIn("1234", "1234", "198.51.100.2")).toEqual({ error: "locked" });
  expect(await board.signedIn(session!, "1234")).toBe(true); // the owner's own devices carry on
  expect((await board.signIn("5678", "5678", "198.51.100.2")).session).toBeString(); // and a new ADMIN_PASSWORD reopens sign-in
});

test("one home network counts as one, and right passwords use up no tries", async () => {
  const board = newBoard();
  for (let i = 0; i < 15; i++) expect((await board.signIn("1234", "1234", "2001:db8:1:2::1")).error).toBeUndefined();
  for (let i = 0; i < 10; i++) expect(await board.signIn("no", "1234", `2001:db8:1:2:${i}::9`)).toEqual({ error: "wrong-password" });
  expect(await board.signIn("1234", "1234", "2001:db8:1:2:ffff::1")).toEqual({ error: "too-many-tries" });
  expect((await board.signIn("1234", "1234", "2001:db8:1:3::1")).session).toBeString();
});

test("a password saved by the first version still works", async () => {
  const db = new Database(":memory:");
  newBoard(db);
  const saved = (password: string) => JSON.stringify({ salt: "salt", hash: pbkdf2Sync(password, "salt", 100_000, 32, "sha256").toString("base64url") });
  for (const [name, value] of [["admin", saved("first")], ["password", saved("chosen")], ["session", '"key"']]) db.query("INSERT INTO settings VALUES (?, ?)").run(name!, value!);
  const board = newBoard(db);
  expect(await board.signIn("first", "first", "a")).toEqual({ error: "wrong-password" });
  expect((await board.signIn("chosen", "first", "a")).session).toBeString();
  for (const { value } of db.query("SELECT value FROM settings WHERE name IN ('admin', 'password')").all() as { value: string }[]) expect(JSON.parse(value).rounds).toBe(10_000);
  expect((await newBoard(db).signIn("chosen", "first", "a")).session).toBeString();
});
