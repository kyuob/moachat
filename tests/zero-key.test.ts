import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cliArgv, createLocalCliParticipant } from "../src/adapters/local-cli";
import { createMailParticipant, matchesMailSubject, stripEmailReplyQuotes } from "../src/adapters/mail-bridge";
import { mockParticipant } from "../src/adapters/mock";
import { getMcpConfigSnippet, installClaudeDesktopMcp, isClaudeDesktopMcpInstalled } from "../src/mcp-installer";
import { runCouncil } from "../src/orchestrator/engine";

async function isolated(fn: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "council-"));
  try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const request = { phase: "answer", system: "System", prompt: '한글 "$(echo unsafe)"\n--help' } as const;
const mail = { id: "mail", label: "Bird", toEmail: "bird@example.com", pollIntervalMs: 1 };

test("Mail matches only the complete tracking tag and strips quoted replies", () => {
  const tag = "[AI단톡방 #abc123]";
  expect(matchesMailSubject("Re: " + tag, tag)).toBe(true);
  expect(matchesMailSubject("[AI단톡방 #abc1234]", tag)).toBe(false);
  expect(matchesMailSubject("Re: other", "")).toBe(false);
  for (const header of ["On Monday, Chris wrote:", "-----Original Message-----", "보낸 사람: Chris", "From: Chris"]) {
    expect(stripEmailReplyQuotes("답장\r\n > quote\r\nSecond\r\n" + header + "\r\nold")).toBe("답장\nSecond");
  }
});

test("Mail sends once, warns before sending, and contributes to debate synthesis", async () => {
  const calls: string[][] = [];
  let warned = false;
  const participant = createMailParticipant(mail, async (script, args) => {
    expect(script).not.toContain(request.prompt);
    expect(warned).toBe(true);
    calls.push(args);
    if (calls.length === 1) return "";
    return "BIRD@example.com\nRe: " + args[0] + "\nUseful reply\n> old";
  });
  const question = request.prompt + " name@example.com";
  const run = await runCouncil({ question, mode: "debate", participants: [participant, mockParticipant({ label: "A" })],
    synthesizer: mockParticipant({ label: "B" }),
    onEvent(event) { if (event.type === "security.warning" && event.label === "Bird") warned = true; } });
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual([mail.toEmail, expect.stringMatching(/^\[AI단톡방 #[a-f0-9]+\]$/), question]);
  expect(calls[1]).toEqual([calls[0]![1], mail.toEmail]);
  expect(run.critiques.map(c => c.reviewer)).toEqual(["Response B"]);
  expect(run.synthesis?.answer).toContain("Useful reply");
  expect(run.synthesis?.answer).not.toContain("> old");
  expect(run.totals.costUsd).toBe(0);
});

test("Mail ignores own copies and unrelated tags, even when already read", async () => {
  let polls = 0;
  const participant = createMailParticipant(mail, async (script, [tag, address]) => {
    if (tag === mail.toEmail) return "";
    expect(script).toContain("every message of inbox");
    expect(script).toContain("sender contains recipientAddress");
    expect(address).toBe(mail.toEmail);
    if (++polls === 1) return `me@example.org\n${tag}\nmy question`;
    if (polls === 2) return `${address}\n[AI단톡방 #other]\nwrong reply`;
    return `${address}\nRe: ${tag}\ncorrect reply`;
  });
  expect(participant.timeoutMs).toBe(181_000);
  expect(createMailParticipant({ ...mail, replyTimeoutMs: 600_000 }).timeoutMs).toBe(601_000);
  expect(() => createMailParticipant({ ...mail, replyTimeoutMs: 600_001 })).toThrow();
  expect((await participant.complete(request)).text).toBe("correct reply");
});

test("Mail timeout and cancellation interrupt polling", async () => {
  const p = createMailParticipant({ ...mail, replyTimeoutMs: 30, pollIntervalMs: 1000 }, async () => "");
  await expect(p.complete(request)).rejects.toThrow("메일 답장을 기다리는 시간이 지났어요");
  const controller = new AbortController();
  const pending = p.complete({ ...request, signal: controller.signal });
  controller.abort(new Error("cancelled"));
  await expect(pending).rejects.toThrow("cancelled");
});

test("standalone MCP launches the bundled core directly", () => {
  const original = process.execPath;
  const command = "/Applications/AI Council.app/Contents/Resources/ai-council-core";
  try {
    process.execPath = command;
    const snippet = JSON.parse(getMcpConfigSnippet("/unused"));
    expect(snippet.mcpServers["ai-council"]).toEqual({ command, args: ["mcp"] });
  } finally {
    process.execPath = original;
  }
});

test("MCP merges and backs up the original only once, preserving other settings", () => isolated(async dir => {
  const path = join(dir, "claude_desktop_config.json");
  const original = { theme: "dark", mcpServers: { other: { command: "other" } } };
  const raw = JSON.stringify(original);
  writeFileSync(path, raw);
  const result = installClaudeDesktopMcp(dir, path);
  expect(result).toMatchObject({ ok: true, alreadyInstalled: false, configPath: path });
  const backup = join(dir, "claude_desktop_config.backup.json");
  expect(result.backupPath).toBe(backup);
  const snippet = JSON.parse(getMcpConfigSnippet(dir));
  expect(snippet.mcpServers["ai-council"]).toEqual({ command: process.execPath, args: ["run", join(dir, "src/cli.ts"), "mcp"] });
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ ...original,
    mcpServers: { ...original.mcpServers, ...snippet.mcpServers } });
  expect(isClaudeDesktopMcpInstalled(dir, path)).toBe(true);
  expect(installClaudeDesktopMcp(dir, path).alreadyInstalled).toBe(true);
  expect(readFileSync(backup, "utf8")).toBe(raw);
}));

test("MCP creates missing directories and leaves malformed config untouched", () => isolated(async dir => {
  const path = join(dir, "new", "config.json");
  expect(installClaudeDesktopMcp(dir, path).ok).toBe(true);
  for (const raw of ["{", '{"mcpServers":[]}']) {
    writeFileSync(path, raw);
    expect(installClaudeDesktopMcp(dir, path).ok).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(raw);
  }
}));

function fakeCli(dir: string, body: string) {
  const path = join(dir, "codex");
  writeFileSync(path, "#!" + process.execPath + "\n" + body, { mode: 0o700 });
  return path;
}

test("CLI argv stays fixed and prompt text arrives literally over stdin", () => isolated(async dir => {
  expect(cliArgv("claude-cli", "claude")).toEqual(["claude", "-p", "--tools", ""]);
  expect(cliArgv("gemini-cli", "gemini").slice(0, 2)).toEqual(["gemini", "-p"]);
  expect(cliArgv("gemini-cli", "/bin/agy", "hello")).toEqual(["/bin/agy", "--disable-slash-commands", "-p", "hello"]);
  const binaryPath = fakeCli(dir, "console.log(JSON.stringify([process.argv.slice(2), await Bun.stdin.text()]))");
  const p = createLocalCliParticipant({ id: "codex-cli", binaryPath });
  const result = await p.complete(request);
  expect(JSON.parse(result.text)).toEqual([["exec", "--skip-git-repo-check", "--sandbox", "read-only", "-"],
    request.system + "\n\n" + request.prompt + "\n"]);
  expect(result.inputTokens).toBeGreaterThan(0);
  expect(result.outputTokens).toBeGreaterThan(0);
}));

test("CLI runs outside the workspace with only allowed environment variables", () => isolated(async dir => {
  const binaryPath = fakeCli(dir, `console.log(JSON.stringify([process.cwd(), process.env.COUNCIL_TEST_SECRET,
    process.env.XDG_COUNCIL_TEST, process.env.HOME]))`);
  process.env.COUNCIL_TEST_SECRET = "private";
  process.env.XDG_COUNCIL_TEST = "allowed";
  try {
    const result = await createLocalCliParticipant({ id: "codex-cli", binaryPath }).complete(request);
    const [cwd, secret, xdg, home] = JSON.parse(result.text);
    expect(realpathSync(cwd)).toBe(realpathSync(join(tmpdir(), "ai-council-cli-sandbox")));
    expect([secret, xdg, home]).toEqual([null, "allowed", process.env.HOME]);
  } finally {
    delete process.env.COUNCIL_TEST_SECRET;
    delete process.env.XDG_COUNCIL_TEST;
  }
}));

test("CLI abort terminates a running subprocess", () => isolated(async dir => {
  const marker = join(dir, "started");
  const binaryPath = fakeCli(dir, `await Bun.write(${JSON.stringify(marker)}, String(process.pid)); await Bun.sleep(3000)`);
  const p = createLocalCliParticipant({ id: "codex-cli", binaryPath });
  const controller = new AbortController();
  const pending = p.complete({ ...request, signal: controller.signal });
  for (let i = 0; i < 200 && !existsSync(marker); i++) await Bun.sleep(5);
  controller.abort(new Error("stopped"));
  await expect(pending).rejects.toThrow("stopped");
  const pid = Number(readFileSync(marker, "utf8"));
  expect(pid).toBeGreaterThan(0);
  expect(() => process.kill(pid, 0)).toThrow();
}));

test("bridge discovers mocked Ollama and runs a local CLI as participant and controller", () => isolated(async dir => {
  const preload = join(dir, "offline.ts");
  writeFileSync(preload, 'globalThis.fetch = async () => Response.json({models:[{name:"offline"}]});');
  fakeCli(dir, 'console.log(JSON.stringify({answer:"mock",claims:[],citations:[],confidence:1}))');
  const commands = [{ id: "d", action: "discover" }, { id: "r", type: "run", question: "why?", useDemo: false,
    cliAssistants: [{ id: "codex-cli", label: "Local" }], controller: "codex-cli" }];
  const child = Bun.spawn([process.execPath, "--preload", preload, "src/cli.ts", "bridge"], {
    env: { ...process.env, HOME: dir, PATH: dir, AI_COUNCIL_DB: ":memory:" },
    stdin: new Blob([commands.map(c => JSON.stringify(c)).join("\n") + "\n"]), stdout: "pipe", stderr: "pipe",
  });
  const output = await new Response(child.stdout).text();
  expect(await new Response(child.stderr).text()).toBe("");
  expect(await child.exited).toBe(0);
  const messages = output.trim().split("\n").map(line => JSON.parse(line));
  const discovery = messages.find(m => m.reqId === "d");
  expect(discovery).toMatchObject({ type: "discovery", mailAvailable: expect.any(Boolean), claudeDesktopMcpInstalled: false });
  expect(discovery.assistants).toContainEqual(expect.objectContaining({ id: "ollama", available: true, models: ["offline"] }));
  expect(discovery.assistants[0].binaryPath).toBe(join(dir, "codex"));
  expect(discovery.mcpSnippet).toBe(getMcpConfigSnippet(process.cwd()));
  const result = messages.find(m => m.type === "result");
  expect(result.run.ledger.map((e: { phase: string }) => e.phase)).toEqual(["answer", "synthesis"]);
  expect(result.run.totals.costUsd).toBe(0);
  expect(result.run.synthesis.answer).toBe("mock");
}));

test("bridge install_mcp writes only to the isolated Claude Desktop config", () => isolated(async dir => {
  const preload = join(dir, "guard.ts");
  writeFileSync(preload, `import { homedir } from "node:os";
    if (homedir() !== ${JSON.stringify(dir)}) throw new Error("Expected isolated home");`);
  const child = Bun.spawn([process.execPath, "--preload", preload, "src/cli.ts", "bridge"], {
    env: { ...process.env, HOME: dir, AI_COUNCIL_DB: ":memory:" },
    stdin: new Blob(['{"id":"i","action":"install_mcp"}\n']), stdout: "pipe", stderr: "pipe",
  });
  const output = await new Response(child.stdout).text();
  expect(await new Response(child.stderr).text()).toBe("");
  expect(await child.exited).toBe(0);
  const path = join(dir, "Library/Application Support/Claude/claude_desktop_config.json");
  expect(JSON.parse(output)).toMatchObject({ type: "mcp_install_result", reqId: "i", ok: true, configPath: path });
  expect(isClaudeDesktopMcpInstalled(process.cwd(), path)).toBe(true);
}));
