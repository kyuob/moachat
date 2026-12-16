import { expect, test } from "bun:test";
import { MacAppBridge, createMacAppParticipant } from "../src/adapters/mac-app-bridge";
import { mockParticipant } from "../src/adapters/mock";
import { runCouncil } from "../src/orchestrator/engine";

function setup() {
  const messages: Parameters<ConstructorParameters<typeof MacAppBridge>[0]>[0][] = [];
  const bridge = new MacAppBridge(message => messages.push(message));
  return { bridge, messages };
}

test("Meta Muse answers in round one and contributes to synthesis", async () => {
  const { bridge, messages } = setup();
  const run = runCouncil({
    mode: "debate", question: "질문\n두 줄",
    participants: [
      createMacAppParticipant({ bridge, appId: "muse-app" }),
      mockParticipant({ label: "A" }),
    ],
    synthesizer: mockParticipant({ label: "B" }),
  });
  await Bun.sleep(1);
  expect(messages).toHaveLength(1);
  const [ask] = messages;
  expect(ask).toMatchObject({ type: "mac_app_ask", appId: "muse-app", prompt: "질문\n두 줄", timeoutMs: 120_000 });
  const text = "첫 문단\n\n마지막 문단";
  bridge.handleAnswer({ requestId: ask.requestId, ok: true, text });
  const result = await run;
  expect(result.answers[0]).toMatchObject({ label: "muse-app", source: "external", value: { answer: text } });
  expect(result.synthesis?.answer).toContain("마지막 문단");
  expect(result.critiques.map(c => c.reviewer)).toEqual(["Response B"]);
  expect(result.totals.costUsd).toBe(0);
  expect(messages).toHaveLength(1);
});

test("abort and timeout cancel exactly once, ignoring stale replies", async () => {
  const { bridge, messages } = setup();
  const controller = new AbortController();
  const pending = bridge.requestAsk("muse-app", "hi", controller.signal);
  expect(messages[0]).toMatchObject({ timeoutMs: 120_000 });
  controller.abort(new Error("stopped"));
  await expect(pending).rejects.toThrow("stopped");
  await expect(bridge.requestAsk("muse-app", "hi", controller.signal)).rejects.toThrow("stopped");
  bridge.handleAnswer({ requestId: messages[0].requestId, ok: true, text: "late" });
  await expect(bridge.requestAsk("muse-app", "hi", undefined, 10)).rejects.toThrow("초과");
  expect(messages).toHaveLength(4);
  for (const i of [0, 2]) {
    expect(messages[i + 1]).toEqual({ type: "mac_app_cancel", requestId: messages[i].requestId });
  }
});

test("Mac app permission failures reach the participant", async () => {
  const { bridge, messages } = setup();
  const member = createMacAppParticipant({ bridge, appId: "muse-app" });
  const pending = member.complete({ phase: "answer", prompt: "hello", system: "" });
  bridge.handleAnswer({ requestId: messages[0].requestId, ok: false, error: "손쉬운 사용 권한 필요" });
  await expect(pending).rejects.toThrow("손쉬운 사용 권한 필요");
});

test("CLI rejects unknown Mac apps and accepts Muse answers by requestId over JSONL", async () => {
  const child = Bun.spawn([process.execPath, "src/cli.ts", "bridge"], {
    env: { ...process.env, AI_COUNCIL_DB: ":memory:" },
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const send = (message: object) => {
    child.stdin.write(JSON.stringify(message) + "\n");
    child.stdin.flush();
  };
  const timer = setTimeout(() => child.kill(), 4000);
  try {
    const invalid = ["pickle-app", "adot-app", "unknown-app"];
    const rejected = new Set<string>();
    for (const id of invalid) {
      send({ type: "run", id, useDemo: true, question: "test", macAppAssistants: [{ id }] });
    }
    send({ type: "run", id: "run", useDemo: true, question: "test", macAppAssistants: [{ id: "muse-app" }] });
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        const message = JSON.parse(line);
        if (message.type === "error") {
          expect(invalid).toContain(message.reqId);
          expect(message.message).toContain("Invalid Mac app assistant");
          rejected.add(message.reqId);
        }
        if (message.type === "mac_app_ask") {
          expect(message).toMatchObject({ appId: "muse-app", timeoutMs: 120_000 });
          send({ action: "mac_app_answer", requestId: message.requestId, ok: true, text: "native reply" });
        }
        if (message.type === "result") {
          expect(rejected).toEqual(new Set(invalid));
          expect(message.run.synthesis.answer).toContain("native reply");
          return;
        }
      }
    }
    throw new Error("Missing bridge result");
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
});

test("apple-local answers, critiques Muse and controls synthesis over JSONL without outbound warnings", async () => {
  const { bridge } = setup();
  expect(createMacAppParticipant({ bridge, appId: "apple-local" })).toMatchObject({
    label: "Apple 온디바이스", outbound: false,
  });
  const child = Bun.spawn([process.execPath, "src/cli.ts", "bridge"], {
    env: { ...process.env, AI_COUNCIL_DB: ":memory:" },
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const send = (message: object) => {
    child.stdin.write(JSON.stringify(message) + "\n");
    child.stdin.flush();
  };
  const timer = setTimeout(() => child.kill(), 4000);
  try {
    send({ type: "run", id: "apple", mode: "debate", question: "user@example.org",
      threadId: "room", conversationHistory: [{ question: "Earlier?", summary: "Earlier answer" }],
      macAppAssistants: [{ id: "apple-local" }, { id: "muse-app" }], controller: "apple-local" });
    const prompts: string[] = [];
    const warnings: string[] = [];
    let buffer = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        const message = JSON.parse(line);
        if (message.type === "error") throw new Error(message.message);
        if (message.event?.type === "security.warning") warnings.push(message.event.label);
        if (message.type === "mac_app_ask") {
          const apple = message.appId === "apple-local";
          if (apple) prompts.push(message.prompt);
          send({ action: "mac_app_answer", requestId: message.requestId, ok: true,
            text: apple ? "reply " + prompts.length : "Muse reply" });
        }
        if (message.type === "result") {
          expect(prompts).toHaveLength(3);
          expect(prompts[0]).toContain("Earlier answer");
          expect(prompts[1]).toContain("Critique each peer");
          expect(prompts[2]).toContain("Synthesize the evidence");
          expect(warnings).toEqual(["muse-app"]);
          expect(message.run).toMatchObject({ threadId: "room", question: "user@example.org",
            synthesis: { answer: "reply 3" }, totals: { costUsd: 0 } });
          expect(message.run.answers[0]).toMatchObject({ source: "model", value: { answer: "reply 1" } });
          expect(message.run.critiques).toHaveLength(1);
          expect(message.run.critiques[0].value.answer).toBe("reply 2");
          return;
        }
      }
    }
    throw new Error("Missing Apple bridge result");
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
});
