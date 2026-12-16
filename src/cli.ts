import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { anthropic } from "./adapters/anthropic";
import { externalPaste } from "./adapters/external-paste";
import { gemini } from "./adapters/gemini";
import { createLocalCliParticipant, discoverLocalAssistants, isCliId } from "./adapters/local-cli";
import { MacAppBridge, createMacAppParticipant, isMacAppId } from "./adapters/mac-app-bridge";
import { checkMailAvailability, createMailParticipant } from "./adapters/mail-bridge";
import { getMcpConfigSnippet, installClaudeDesktopMcp, isClaudeDesktopMcpInstalled, isStandaloneCore } from "./mcp-installer";
import { demoParticipants } from "./adapters/mock";
import { openAICompatible } from "./adapters/openai-compat";
import { runCouncil } from "./orchestrator/engine";
import { deleteRun, renameRun, RunStore } from "./orchestrator/store";
import { redactSecrets, requestSignal } from "./security";
import { isLimit, isRecord } from "./types";
import type { Participant, ProviderConfig } from "./types";

const openAIUrls: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  perplexity: "https://api.perplexity.ai",
  xai: "https://api.x.ai/v1",
  grok: "https://api.x.ai/v1",
  openrouter: "https://openrouter.ai/api/v1",
  ollama: "http://localhost:11434/v1",
  kanana: "http://localhost:11434/v1",
};

export async function loadCouncilConfig(path: string) {
  const source = await readFile(path, "utf8");
  let config: unknown;
  try {
    config = JSON.parse(source);
  } catch {
    throw new Error("Invalid JSON in council configuration");
  }
  return configureCouncil(config);
}

function configureCouncil(config: unknown, macBridge?: MacAppBridge) {
  const stdinOnly = !!macBridge;
  if (!isRecord(config) || !Array.isArray(config.participants) || (!stdinOnly && !config.participants.length)) {
    throw new Error("Configuration requires participants and a synthesizer");
  }
  const secrets: string[] = [];
  function adapter(entry: unknown): Participant {
    if (!isRecord(entry) || typeof entry.label !== "string" || typeof entry.model !== "string" ||
        !entry.label.trim() || !entry.model.trim() || typeof entry.provider !== "string") {
      throw new Error("Each provider requires provider, label and model strings");
    }
    const { provider, label, model, baseUrl, apiKey, apiKeyEnv, timeoutMs, inputUsdPerMillion, outputUsdPerMillion } = entry;
    if (stdinOnly && apiKeyEnv !== undefined) throw new Error("Bridge credentials must be sent on stdin");
    if ((apiKey !== undefined && typeof apiKey !== "string") ||
        (apiKeyEnv !== undefined && (typeof apiKeyEnv !== "string" || !apiKeyEnv)) ||
        (apiKey !== undefined && apiKeyEnv !== undefined)) {
      throw new Error("Use either apiKey or apiKeyEnv for a provider");
    }
    const key = typeof apiKeyEnv === "string" ? process.env[apiKeyEnv] : apiKey;
    if (apiKeyEnv !== undefined && !key) throw new Error("A configured API key environment variable is missing");
    if (key) secrets.push(key);
    if (baseUrl !== undefined) {
      const url = typeof baseUrl === "string" ? URL.parse(baseUrl) : null;
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error("baseUrl must be an HTTP(S) API base URL without credentials, query or fragment");
      }
    }
    if (timeoutMs !== undefined) {
      if (typeof timeoutMs !== "number") throw new Error("Invalid timeoutMs");
      requestSignal(undefined, timeoutMs);
    }
    if ((inputUsdPerMillion !== undefined && !isLimit(inputUsdPerMillion)) ||
        (outputUsdPerMillion !== undefined && !isLimit(outputUsdPerMillion))) {
      throw new Error("Invalid provider pricing");
    }
    const settings: ProviderConfig = { label, model, baseUrl: baseUrl as string | undefined, apiKey: key,
      timeoutMs, inputUsdPerMillion, outputUsdPerMillion };
    if (provider === "anthropic") return anthropic(settings);
    if (provider === "gemini") return gemini(settings);
    if (Object.hasOwn(openAIUrls, provider)) {
      return openAICompatible({ ...settings, baseUrl: settings.baseUrl ?? openAIUrls[provider] });
    }
    if (provider === "openai-compatible" && settings.baseUrl) return openAICompatible(settings);
    throw new Error("Unsupported provider or missing openai-compatible baseUrl");
  }
  const participants = config.participants.map(adapter);
  if (!stdinOnly) return { participants, synthesizer: adapter(config.synthesizer), secrets };

  const { cliAssistants = [], mailAssistants = [] } = config;
  if (!Array.isArray(cliAssistants) || !Array.isArray(mailAssistants)) throw new Error("Invalid assistants");
  for (const item of cliAssistants) {
    if (!isRecord(item) || !isCliId(item.id) ||
        (item.label !== undefined && typeof item.label !== "string")) throw new Error("Invalid CLI assistant");
    participants.push(createLocalCliParticipant({ id: item.id, label: item.label }));
  }
  for (const item of mailAssistants) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.email !== "string" ||
        typeof item.label !== "string" || (item.timeoutSec !== undefined && !isLimit(item.timeoutSec))) {
      throw new Error("Invalid mail assistant");
    }
    participants.push(createMailParticipant({ id: item.id, label: item.label, toEmail: item.email,
      replyTimeoutMs: item.timeoutSec === undefined ? undefined : item.timeoutSec * 1000 }));
  }
  const controller = config.controller ?? config.synthesizer ?? cliAssistants[0]?.id;
  if (controller === "apple-local" && macBridge) {
    const synthesizer = createMacAppParticipant({
      bridge: macBridge, appId: controller, label: "Apple 온디바이스 (종합)",
    });
    return { participants, synthesizer, secrets };
  }
  if (isCliId(controller)) {
    const synthesizer = createLocalCliParticipant({ id: controller, label: `${controller} (종합)` });
    return { participants, synthesizer, secrets };
  }
  if (typeof controller === "string") {
    const provider = [config.synthesizer, ...config.participants].find(entry =>
      isRecord(entry) && entry.provider === controller);
    if (!provider) throw new Error("Missing controller provider settings");
    return { participants, synthesizer: adapter({ ...provider, label: `${controller} (종합)` }), secrets };
  }
  return { participants, synthesizer: adapter(controller), secrets };
}

async function serveBridge() {
  const root = resolve(import.meta.dir, "..");
  const send = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
  const macAppBridge = new MacAppBridge(send);
  const store = new RunStore(process.env.AI_COUNCIL_DB ?? "ai-council.sqlite");
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  const active = new Map<string, AbortController>();
  const pending = new Set<Promise<void>>();
  const stop = () => {
    lines.close();
    process.stdin.pause();
    for (const controller of active.values()) controller.abort();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);

  async function handle(line: string) {
    let reqId: string | null = null;
    let secrets: string[] = [];
    try {
      let request: unknown;
      try {
        request = JSON.parse(line);
      } catch {
        throw new Error("Invalid bridge JSON");
      }
      if (isRecord(request) && request.action === "mac_app_answer") {
        const { requestId, ok, text, error } = request;
        if (typeof requestId !== "string" || typeof ok !== "boolean" ||
            (text !== undefined && typeof text !== "string") ||
            (error !== undefined && typeof error !== "string")) throw new Error("Invalid Mac app answer");
        macAppBridge.handleAnswer({ requestId, ok, text, error });
        return;
      }
      if (!isRecord(request) || typeof request.id !== "string" || !request.id.trim()) {
        throw new Error("A bridge request ID is required");
      }
      reqId = request.id;
      const action = request.type ?? request.action;
      if (action === "discover") {
        send({ type: "discovery", reqId, assistants: await discoverLocalAssistants(),
          mailAvailable: checkMailAvailability(), claudeDesktopMcpInstalled: isClaudeDesktopMcpInstalled(root),
          mcpSnippet: getMcpConfigSnippet(root) });
        return;
      }
      if (action === "install_mcp") {
        const { ok, message, configPath } = installClaudeDesktopMcp(root);
        send({ type: "mcp_install_result", reqId, ok, message, configPath });
        return;
      }
      if (action === "rename_thread" || action === "delete_thread") {
        const id = request.threadId ?? reqId;
        if (typeof id !== "string") throw new Error("Invalid thread ID");
        for (const runId of active.keys()) {
          if ((store.load(runId)?.threadId ?? runId) === id) throw new Error("Cannot modify an active run");
        }
        if (action === "rename_thread") {
          if (typeof request.title !== "string") throw new Error("Invalid title");
          store.renameThread(id, request.title);
        } else {
          store.deleteThread(id);
        }
        send({ type: "history", reqId, runs: store.threadHistory(20) });
        return;
      }
      if (action === "rename_run" || action === "delete_run") {
        const id = request.runId === undefined ? reqId : request.runId;
        if (typeof id !== "string") throw new Error("Invalid run ID");
        if (active.has(id)) throw new Error("Cannot modify an active run");
        if (action === "rename_run") {
          if (typeof request.title !== "string") throw new Error("Invalid title");
          await renameRun(store, id, request.title);
        } else {
          await deleteRun(store, id);
        }
        send({ type: "history", reqId, runs: store.history(20) });
        return;
      }
      if (action === "history") {
        const limit = request.limit === undefined ? 20 : request.limit;
        if (!isLimit(limit) || !Number.isSafeInteger(limit)) throw new Error("Invalid history limit");
        send({ type: "history", reqId, runs: request.groupByThread === true ? store.threadHistory(limit) : store.history(limit) });
        return;
      }
      if (request.type === "cancel") {
        const { runId } = request;
        const controller = typeof runId === "string" ? active.get(runId) : undefined;
        if (!controller) throw new Error("Run is no longer active");
        controller.abort();
        send({ type: "cancelled", reqId, runId });
        return;
      }
      if (request.type !== "run") throw new Error("Unknown bridge command");
      const { question, mode, useDemo = false, maxCostUsd, maxTotalTokens, externalReplies = [] } = request;
      if (typeof question !== "string" || !question.trim() ||
          (mode !== undefined && mode !== "fast" && mode !== "debate") ||
          typeof useDemo !== "boolean" || !Array.isArray(externalReplies)) {
        throw new Error("Invalid bridge run arguments");
      }
      const { threadId, conversationHistory = [] } = request;
      if ((threadId !== undefined && typeof threadId !== "string") || !Array.isArray(conversationHistory) ||
          conversationHistory.some(turn => !isRecord(turn) || typeof turn.question !== "string" ||
            typeof turn.summary !== "string")) throw new Error("Invalid conversation history");
      const configuration = useDemo
        ? { ...demoParticipants(), secrets: [] }
        : configureCouncil({ participants: [], ...request }, macAppBridge);
      secrets = configuration.secrets;
      if (useDemo) {
        // Give the parent time to render the run and send a cancellation during the demo.
        for (const member of [...configuration.participants, configuration.synthesizer]) {
          const complete = member.complete.bind(member);
          member.complete = async (input) => {
            await Bun.sleep(180);
            return complete(input);
          };
        }
      }
      const { macAppAssistants = [] } = request;
      if (!Array.isArray(macAppAssistants) || macAppAssistants.length > 2) {
        throw new Error("Invalid Mac app assistants");
      }
      const appIds = new Set<string>();
      for (const item of macAppAssistants) {
        if (!isRecord(item) || !isMacAppId(item.id) || appIds.has(item.id) ||
            (item.label !== undefined && typeof item.label !== "string")) throw new Error("Invalid Mac app assistant");
        appIds.add(item.id);
        configuration.participants.push(createMacAppParticipant({
          bridge: macAppBridge, appId: item.id, label: item.label,
        }));
      }
      for (const reply of externalReplies) {
        if (!isRecord(reply) || typeof reply.label !== "string" || !reply.label.trim() ||
            typeof reply.text !== "string" || !reply.text.trim()) throw new Error("Invalid external reply");
        configuration.participants.push(externalPaste(reply.label, reply.text));
      }
      if ((maxCostUsd !== undefined && !isLimit(maxCostUsd)) ||
          (maxTotalTokens !== undefined && (!isLimit(maxTotalTokens) || !Number.isSafeInteger(maxTotalTokens)))) {
        throw new Error("Invalid bridge budget");
      }
      const controller = new AbortController();
      let runId: string | undefined;
      try {
        const run = await runCouncil({
          ...configuration, question, threadId, conversationHistory, mode, maxCostUsd, maxTotalTokens, store, signal: controller.signal,
          onEvent(event) {
            if (event.type === "run.started") {
              runId = event.runId;
              active.set(runId, controller);
            }
            // The engine checkpoints before publishing answer and critique completions.
            const snapshot = event.type === "participant.finished" && event.phase !== "synthesis"
              ? store.load(event.runId) : undefined;
            send({ type: "event", reqId, event, snapshot });
          },
        });
        send({ type: "result", reqId, run });
      } finally {
        if (runId) active.delete(runId);
      }
    } catch (error) {
      send({ type: "error", reqId, message: redactSecrets(String(error), secrets) });
    }
  }

  lines.on("line", (line) => {
    const task = handle(line).finally(() => pending.delete(task));
    pending.add(task);
  });
  try {
    await new Promise<void>((resolve) => lines.once("close", resolve));
  } finally {
    try {
      await Promise.all(pending);
    } finally {
      process.off("SIGTERM", stop);
      process.off("SIGINT", stop);
      store.close();
    }
  }
}

function numericOption(value: string | undefined, name: string, integer = false): number | undefined {
  if (value === undefined) return;
  const number = Number(value);
  if (!value.trim() || !isLimit(number) || (integer && !Number.isSafeInteger(number))) {
    throw new Error(`Invalid --${name}`);
  }
  return number;
}

async function main([command, ...args]: string[]) {
  // Claude Desktop and direct CLI launches don't inherit the Swift bridge environment.
  if (isStandaloneCore() && process.env.AI_COUNCIL_DB === undefined) {
    const directory = resolve(homedir(), "Library/Application Support/AI Council");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    process.env.AI_COUNCIL_DB = resolve(directory, "ai-council.sqlite");
  }
  if (command === "bridge" && args.length === 0) {
    await serveBridge();
    return;
  }
  if (command === "mcp" && args.length === 0) {
    const { serveMcp } = await import("./mcp-server");
    await serveMcp();
    return;
  }
  if (command === "status" && args.length === 1) {
    const store = new RunStore(process.env.AI_COUNCIL_DB);
    try {
      const result = store.load(args[0]!);
      if (!result) throw new Error("Run not found");
      console.log(JSON.stringify(result, null, 2));
    } finally {
      store.close();
    }
    return;
  }
  if (command !== "demo" && command !== "ask") {
    throw new Error('Usage: council demo|ask [options] "<question>" | status <runId> | mcp | bridge');
  }

  const common = { mode: { type: "string" }, json: { type: "boolean" } } as const;
  const options = {
    ...common, config: { type: "string" }, "max-usd": { type: "string" },
    "max-tokens": { type: "string" }, paste: { type: "string", multiple: true },
  } as const;
  const parseAsk = () => parseArgs({ args, allowPositionals: true, options });
  const { values, positionals }: ReturnType<typeof parseAsk> = command === "ask"
    ? parseAsk()
    : parseArgs({ args, allowPositionals: true, options: common });
  const mode = values.mode ?? "fast";
  const [question] = positionals;
  if (positionals.length !== 1 || !question?.trim()) throw new Error("Provide one quoted question");
  if (mode !== "fast" && mode !== "debate") throw new Error("--mode must be fast or debate");
  if (command === "ask" && !values.config) throw new Error("ask requires --config <path>");

  const maxCostUsd = numericOption(values["max-usd"], "max-usd");
  const maxTotalTokens = numericOption(values["max-tokens"], "max-tokens", true);
  const configuration = values.config ? await loadCouncilConfig(values.config) : demoParticipants();
  for (const paste of values.paste ?? []) {
    const separator = paste.indexOf("=");
    if (separator <= 0 || separator === paste.length - 1) throw new Error("Use --paste label=file");
    const text = await readFile(paste.slice(separator + 1), "utf8");
    configuration.participants.push(externalPaste(paste.slice(0, separator), text));
  }

  const store = new RunStore(process.env.AI_COUNCIL_DB);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const result = await runCouncil({
      ...configuration, question, mode, maxCostUsd, maxTotalTokens, store, signal: controller.signal,
      onEvent(event) {
        if (values.json) console.log(JSON.stringify(event));
        else if (event.type === "security.warning") console.error(`Privacy warning: ${event.findings.join(", ")}`);
      },
    });
    if (!values.json) {
      console.log(`Run ${result.runId} (${result.status})\n\n${result.synthesis?.answer ?? ""}\n`);
      console.table(result.comparison.map(({ response, label, value, error }) => ({
        response, participant: label, answer: value?.answer ?? error, confidence: value?.confidence ?? null,
      })));
      console.log(`${result.totals.totalTokens} tokens · $${result.totals.costUsd} USD`);
      if (result.budgetExceeded) console.log("Budget reached");
    }
    if (result.status === "cancelled") process.exitCode = 130;
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
    store.close();
  }
}

if (import.meta.main) {
  await main(process.argv.slice(2)).catch((error) => {
    console.error(redactSecrets(String(error)));
    process.exitCode = 1;
  });
}
