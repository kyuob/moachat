import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { isRecord } from "./types";

function defaultPath() {
  return join(homedir(), "Library/Application Support/Claude/claude_desktop_config.json");
}

export function isStandaloneCore() {
  return basename(process.execPath) === "ai-council-core";
}

function server(repoRoot: string) {
  if (isStandaloneCore()) return { command: process.execPath, args: ["mcp"] };
  return { command: process.execPath, args: ["run", resolve(repoRoot, "src/cli.ts"), "mcp"] };
}

export function getMcpConfigSnippet(repoRoot: string) {
  return JSON.stringify({ mcpServers: { "ai-council": server(repoRoot) } }, null, 2);
}

function readConfig(configPath: string, repoRoot: string) {
  let original: string | undefined;
  try {
    original = readFileSync(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const config: unknown = JSON.parse(original ?? "{}");
  if (!isRecord(config)) throw new Error("Invalid config");
  const servers = config.mcpServers === undefined ? {} : config.mcpServers;
  if (!isRecord(servers)) throw new Error("Invalid mcpServers");
  const current = servers["ai-council"];
  const expected = server(repoRoot);
  const installed = isRecord(current) && current.command === expected.command &&
    JSON.stringify(current.args) === JSON.stringify(expected.args);
  return { original, config, servers, expected, installed };
}

export function isClaudeDesktopMcpInstalled(repoRoot: string, configPath = defaultPath()) {
  try {
    return readConfig(configPath, repoRoot).installed;
  } catch {
    return false;
  }
}

function atomicWrite(path: string, text: string) {
  const temp = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
    renameSync(temp, path);
  } catch (error) {
    try { unlinkSync(temp); } catch { /* No temporary file to remove. */ }
    throw error;
  }
}

export function installClaudeDesktopMcp(repoRoot: string, configPath = defaultPath()) {
  let backupPath: string | undefined;
  try {
    const { original, config, servers, expected, installed } = readConfig(configPath, repoRoot);
    if (installed) return { ok: true, configPath, alreadyInstalled: true, message: "이미 연결되어 있어요." };
    mkdirSync(dirname(configPath), { recursive: true });
    if (original !== undefined) {
      const backup = join(dirname(configPath), "claude_desktop_config.backup.json");
      if (resolve(backup) === resolve(configPath)) throw new Error("Invalid backup path");
      atomicWrite(backup, original);
      backupPath = backup;
    }
    config.mcpServers = { ...servers, "ai-council": expected };
    atomicWrite(configPath, JSON.stringify(config, null, 2) + "\n");
    return { ok: true, configPath, backupPath, alreadyInstalled: false,
      message: "연결 설정을 저장했어요. Claude Desktop을 완전히 종료한 후 다시 열어 주세요." };
  } catch {
    return { ok: false, configPath, backupPath, alreadyInstalled: false,
      message: "Claude Desktop 설정 파일의 JSON 형식과 쓰기 권한을 확인해 주세요." };
  }
}
