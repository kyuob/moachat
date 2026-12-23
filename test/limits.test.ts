import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { Board } from "../src/board";

function newBoard() {
  const db = new Database(":memory:");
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
