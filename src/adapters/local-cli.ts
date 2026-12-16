import { mkdirSync, readdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { requestSignal } from "../security";
import { isRecord, type Participant } from "../types";
import { runProcess } from "./subprocess";

const assistants = {
  "codex-cli": { name: "Dots / ChatGPT", commands: ["codex"] },
  "claude-cli": { name: "Duet / Claude", commands: ["claude"] },
  "gemini-cli": { name: "Spark / Gemini", commands: ["agy", "gemini"] },
};
export type CliId = keyof typeof assistants;
export function isCliId(id: unknown): id is CliId {
  return typeof id === "string" && Object.hasOwn(assistants, id);
}

export interface LocalAssistant {
  id: CliId | "ollama";
  kind: "cli" | "ollama";
  name: string;
  available: boolean;
  binaryPath?: string;
  models?: string[];
  detail: string;
}

function searchPath() {
  const paths = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", join(homedir(), ".local/bin")];
  const nvm = join(homedir(), ".nvm/versions/node");
  try {
    for (const version of readdirSync(nvm).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))) {
      paths.push(join(nvm, version, "bin"));
    }
  } catch { /* nvm is optional */ }
  return paths.filter(Boolean).join(":");
}

function locate(id: CliId, PATH: string) {
  for (const command of assistants[id].commands) {
    const binary = Bun.which(command, { PATH });
    if (binary) return binary;
  }
}

export async function discoverLocalAssistants(): Promise<LocalAssistant[]> {
  const path = searchPath();
  const result: LocalAssistant[] = Object.keys(assistants).filter(isCliId).map(id => {
    const binaryPath = locate(id, path);
    return { id, kind: "cli", name: assistants[id].name, binaryPath, available: !!binaryPath,
      detail: binaryPath ? "설치되어 있어요. 로그인한 계정으로 사용해요." : "터미널 도구를 설치하고 로그인해 주세요." };
  });
  const ollama: LocalAssistant = { id: "ollama", kind: "ollama", name: "Ollama", available: false,
    models: [], detail: "Ollama 앱을 실행해 주세요." };
  try {
    const response = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(1200), redirect: "error",
    });
    const data: unknown = response.ok && await response.json();
    if (isRecord(data) && Array.isArray(data.models)) {
      ollama.models = data.models.flatMap(model =>
        isRecord(model) && typeof model.name === "string" && model.name.trim() ? [model.name] : []);
      ollama.available = true;
      ollama.detail = ollama.models.length ? "로컬 모델을 사용할 수 있어요." : "Ollama에서 모델을 다운로드해 주세요.";
    }
  } catch { /* An offline Ollama server does not affect CLI discovery. */ }
  return [...result, ollama];
}

export function cliArgv(id: CliId, binary: string, promptInput = ""): string[] {
  switch (id) {
    case "codex-cli": return [binary, "exec", "--skip-git-repo-check", "--sandbox", "read-only", "-"];
    case "claude-cli": return [binary, "-p", "--tools", ""];
    case "gemini-cli": return basename(binary) === "agy"
      ? [binary, "--disable-slash-commands", "-p", promptInput]
      : [binary, "-p", "Answer the request supplied on stdin."];
  }
}

export function createLocalCliParticipant({ id, label = assistants[id].name, binaryPath, timeoutMs = 120_000 }:
  { id: CliId; label?: string; binaryPath?: string; timeoutMs?: number }): Participant {
  return {
    label, timeoutMs, aliases: assistants[id].commands, inputUsdPerMillion: 0, outputUsdPerMillion: 0,
    async complete({ system, prompt, signal }) {
      const path = searchPath();
      const binary = binaryPath ?? locate(id, path);
      if (!binary) throw new Error(`${label} 도구를 설치하고 로그인해 주세요.`);
      const env: NodeJS.ProcessEnv = { PATH: `${dirname(binary)}:${path}` };
      const allowed = new Set(["HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM", "TMPDIR"]);
      for (const [key, value] of Object.entries(process.env)) {
        if (allowed.has(key) || key.startsWith("XDG_")) env[key] = value;
      }
      const input = `${system}\n\n${prompt}\n`;
      const sandboxDir = join(tmpdir(), "ai-council-cli-sandbox");
      mkdirSync(sandboxDir, { recursive: true });
      const usesPromptArg = id === "gemini-cli" && basename(binary) === "agy";
      const argv = cliArgv(id, binary, usesPromptArg ? input : "");
      const { code, stdout } = await runProcess(argv, usesPromptArg ? "" : input, requestSignal(signal, timeoutMs), env, sandboxDir);
      if (code !== 0 || !stdout) throw new Error(`${label}에서 답변을 받지 못했어요. 터미널에서 로그인을 확인해 주세요.`);
      return { text: stdout, inputTokens: Math.ceil(Buffer.byteLength(input) / 4),
        outputTokens: Math.ceil(Buffer.byteLength(stdout) / 4) };
    },
  };
}
