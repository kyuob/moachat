import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { deleteRun, renameRun, RunStore } from "../src/orchestrator/store";

test("rename preserves the question and other fields, blank resets, delete is idempotent", async () => {
  const dir = mkdtempSync(join(tmpdir(), "council-store-"));
  try {
    const run = { runId: "run_1-A", question: "Original?", answers: [{ label: "A" }] };
    const file = Bun.file(join(dir, run.runId + ".json"));
    await Bun.write(file, JSON.stringify(run));
    const renamed = { ...run, title: "새 이름" };
    expect(await renameRun(dir, run.runId, "  새 이름\n")).toEqual(renamed);
    expect(await file.json()).toEqual(renamed);
    expect(await renameRun(dir, run.runId, " \t\n")).toEqual(run);
    expect(await file.json()).toEqual(run);
    expect(await deleteRun(dir, run.runId)).toBe(true);
    expect(await deleteRun(dir, run.runId)).toBe(false);
    expect(await renameRun(dir, run.runId, "missing")).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("both mutations reject traversal and malformed IDs before accessing files", async () => {
  for (const id of ["", "..", "../outside", "/absolute", "a/b", "a\\b", "a.b", "a b", "a\0", "a\n"]) {
    await expect(renameRun("unused", id, "title")).rejects.toThrow("Invalid run ID");
    await expect(deleteRun("unused", id)).rejects.toThrow("Invalid run ID");
  }
});

test("JSONL bridge protects active runs and returns persisted history after rename, reset and delete", async () => {
  const dir = mkdtempSync(join(tmpdir(), "council-bridge-"));
  const db = join(dir, "runs.sqlite");
  const child = Bun.spawn([process.execPath, "run", "src/cli.ts", "bridge"], {
    stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env, AI_COUNCIL_DB: db },
  });
  const lines = createInterface({ input: Readable.fromWeb(child.stdout) })[Symbol.asyncIterator]();
  function send(request: object) {
    child.stdin.write(JSON.stringify(request) + "\n");
    child.stdin.flush();
  }
  async function receive() {
    const line = await lines.next();
    if (line.done) throw new Error("Unexpected end of bridge output");
    return JSON.parse(line.value);
  }
  try {
    send({ type: "run", id: "demo", useDemo: true, question: "Original?" });
    const id = (await receive()).event.runId;
    send({ action: "rename_run", id, title: "blocked" });
    send({ type: "delete_run", id });
    let errors = 0;
    let result;
    while (!result || errors < 2) {
      const message = await receive();
      if (message.type === "event") continue;
      if (message.type === "result") result = message.run;
      else {
        expect(message).toMatchObject({ type: "error", reqId: id });
        expect(message.message).toContain("active run");
        errors++;
      }
    }
    for (const action of ["rename_run", "delete_run"]) {
      send({ action, id: "../bad", title: "invalid" });
      expect(await receive()).toMatchObject({ type: "error", reqId: "../bad" });
    }
    send({ action: "rename_run", id, title: "  Renamed  " });
    expect(await receive()).toEqual({ type: "history", reqId: id, runs: [{ ...result, title: "Renamed" }] });
    const store = new RunStore(db);
    try {
      expect(store.load(id)?.title).toBe("Renamed");
      send({ type: "rename_run", id: "reset", runId: id, title: " " });
      expect(await receive()).toEqual({ type: "history", reqId: "reset", runs: [result] });
      send({ action: "delete_run", id });
      expect(await receive()).toEqual({ type: "history", reqId: id, runs: [] });
      expect(store.load(id)).toBeNull();
    } finally {
      store.close();
    }
    child.stdin.end();
    expect(await child.exited).toBe(0);
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
    rmSync(dir, { recursive: true, force: true });
  }
});
