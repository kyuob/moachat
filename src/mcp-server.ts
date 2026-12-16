import { createInterface } from "node:readline";
import { externalPaste } from "./adapters/external-paste";
import { demoParticipants } from "./adapters/mock";
import { loadCouncilConfig } from "./cli";
import { runCouncil } from "./orchestrator/engine";
import { RunStore } from "./orchestrator/store";
import { redactSecrets } from "./security";
import { isLimit, isRecord } from "./types";

const askSchema = {
  type: "object",
  required: ["question"],
  properties: {
    question: { type: "string", minLength: 1 },
    mode: { enum: ["fast", "debate"] },
    useDemo: { type: "boolean" },
    maxCostUsd: { type: "number", minimum: 0 },
    maxTotalTokens: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    externalReplies: { type: "array", items: {
      type: "object", required: ["label", "text"],
      properties: { label: { type: "string", minLength: 1 }, text: { type: "string" } },
    } },
  },
};

const tools = [
  { name: "council.ask", description: "Run AI Council and return synthesis, comparisons and usage.", inputSchema: askSchema },
  {
    name: "council.status", description: "Read a saved AI Council run and its usage.",
    inputSchema: { type: "object", required: ["runId"], properties: { runId: { type: "string", minLength: 1 } } },
  },
];

function validReply(value: unknown): value is { label: string; text: string } {
  return isRecord(value) && typeof value.label === "string" && !!value.label.trim() && typeof value.text === "string";
}

function success(value: object) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
}

export async function serveMcp() {
  const store = new RunStore(process.env.AI_COUNCIL_DB);
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  const pending = new Set<Promise<void>>();
  const send = (message: object) => { process.stdout.write(`${JSON.stringify(message)}\n`); };
  const rpcError = (id: unknown, code: number, message: string) =>
    send({ jsonrpc: "2.0", id, error: { code, message } });

  async function handle(line: string) {
    let request: unknown;
    try {
      request = JSON.parse(line);
    } catch {
      rpcError(null, -32700, "Parse error");
      return;
    }
    if (!isRecord(request) || request.jsonrpc !== "2.0") {
      rpcError(null, -32600, "Invalid Request");
      return;
    }
    if (!Object.hasOwn(request, "method") && (Object.hasOwn(request, "result") || Object.hasOwn(request, "error"))) {
      return;
    }
    const { id, method, params } = request;
    if (typeof method !== "string" || (id !== undefined && typeof id !== "string" && typeof id !== "number")) {
      rpcError(null, -32600, "Invalid Request");
      return;
    }
    if (id === undefined) return; // Includes notifications/initialized. Notifications have no response.
    const reply = (result: object) => send({ jsonrpc: "2.0", id, result });
    if (params !== undefined && !isRecord(params)) {
      rpcError(id, -32602, "Invalid params");
      return;
    }
    switch (method) {
      case "initialize": {
        const version = params?.protocolVersion;
        if (typeof version !== "string" || !isRecord(params?.capabilities) ||
            !isRecord(params?.clientInfo) || typeof params.clientInfo.name !== "string" ||
            typeof params.clientInfo.version !== "string") {
          rpcError(id, -32602, "Invalid initialize params");
          return;
        }
        reply({
          protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"].includes(version)
            ? version : "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "ai-council", version: "0.1.0" },
        });
        return;
      }
      case "ping":
        reply({});
        return;
      case "tools/list":
        reply({ tools });
        return;
      case "tools/call":
        break;
      default:
        rpcError(id, -32601, "Method not found");
        return;
    }

    const args = params?.arguments === undefined ? {} : params.arguments;
    if (!isRecord(args)) {
      rpcError(id, -32602, "Invalid tool arguments");
      return;
    }
    try {
      if (params?.name === "council.status") {
        if (typeof args.runId !== "string" || !args.runId.trim()) throw new Error("runId is required");
        const run = store.load(args.runId);
        if (!run) throw new Error("Run not found");
        reply(success(run));
      } else if (params?.name === "council.ask") {
        const { question, mode, useDemo, maxCostUsd, maxTotalTokens, externalReplies } = args;
        if (typeof question !== "string" || !question.trim() ||
            (mode !== undefined && mode !== "fast" && mode !== "debate") ||
            (useDemo !== undefined && typeof useDemo !== "boolean") ||
            (maxCostUsd !== undefined && !isLimit(maxCostUsd)) ||
            (maxTotalTokens !== undefined && (!isLimit(maxTotalTokens) || !Number.isSafeInteger(maxTotalTokens))) ||
            (externalReplies !== undefined && (!Array.isArray(externalReplies) || !externalReplies.every(validReply)))) {
          throw new Error("Invalid council.ask arguments");
        }
        const path = process.env.AI_COUNCIL_CONFIG;
        if (!useDemo && !path) throw new Error("Set AI_COUNCIL_CONFIG or useDemo: true");
        const config = useDemo ? demoParticipants() : await loadCouncilConfig(path!);
        config.participants.push(...(externalReplies ?? []).map(({ label, text }) => externalPaste(label, text)));
        const run = await runCouncil({
          ...config, question, mode, maxCostUsd, maxTotalTokens, store,
          onEvent(event) {
            if (event.type === "security.warning") console.error(JSON.stringify(event));
          },
        });
        reply(success(run));
      } else {
        rpcError(id, -32602, "Unknown tool");
      }
    } catch (error) {
      reply({ isError: true, content: [{ type: "text", text: redactSecrets(String(error)) }] });
    }
  }

  try {
    for await (const line of lines) {
      const task = handle(line).finally(() => pending.delete(task));
      pending.add(task);
    }
    await Promise.all(pending);
  } finally {
    lines.close();
    store.close();
  }
}

if (import.meta.main) await serveMcp();
