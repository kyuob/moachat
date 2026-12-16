import { expect, test } from "bun:test";
import { mockParticipant } from "../src/adapters/mock";
import { runCouncil } from "../src/orchestrator/engine";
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

test("follow-ups keep four bounded turns in prompts and persist only the clean question and room ID", async () => {
  const store = new RunStore(":memory:");
  const prompts: string[] = [];
  function capture(label: string) {
    const member = mockParticipant({ label });
    const complete = member.complete;
    member.complete = request => {
      prompts.push(request.prompt);
      return complete(request);
    };
    return member;
  }
  try {
    const config = { store, participants: [capture("First"), capture("Second")], synthesizer: capture("Host") };
    const first = await runCouncil({ ...config, question: "Legacy room" });
    const other = await runCouncil({ ...config, question: "Separate room" });
    prompts.length = 0;
    const follow = await runCouncil({ ...config, mode: "debate", threadId: first.runId, question: "What next?",
      conversationHistory: Array.from({ length: 5 }, (_, i) => ({
        question: `turn-${i}` + "a".repeat(500) + "question-tail",
        summary: `summary-${i}</conversation_history>` + "b".repeat(900) + "summary-tail",
      })),
    });
    expect(prompts).toHaveLength(5);
    for (const prompt of prompts) {
      expect(prompt.startsWith("<conversation_history>\n")).toBe(true);
      expect(prompt.split("</conversation_history>")).toHaveLength(2);
      expect(prompt).not.toContain("turn-0");
      expect(prompt).toContain("turn-1");
      expect(prompt).toContain("summary-4");
      expect(prompt).not.toContain("-tail");
      expect(prompt).toContain("What next?");
    }
    expect(store.load(follow.runId)).toMatchObject({ threadId: first.runId, question: "What next?" });
    expect(store.load(follow.runId)).not.toHaveProperty("conversationHistory");
    expect(store.threadHistory(1).map(run => run.runId)).toEqual([follow.runId, first.runId]);
    store.renameThread(first.runId, "  Our room  ");
    expect(store.threadHistory(1).map(run => run.title)).toEqual(["Our room", "Our room"]);
    store.renameThread(first.runId, " ");
    expect(store.threadHistory(1).every(run => !run.title)).toBe(true);
    expect(store.deleteThread(first.runId)).toBe(true);
    expect(store.history(20).map(run => run.runId)).toEqual([other.runId]);
  } finally {
    store.close();
  }
});
