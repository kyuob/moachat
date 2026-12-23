import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PASSWORD = "correct horse battery";

export const newState = () => mkdtempSync(join(tmpdir(), "moachat-board-"));
export const KINDS = ["Cloudflare", "Bun"] as const;
export type Kind = (typeof KINDS)[number];

/** Runs the real server locally with throwaway storage, or with `state` from an earlier run. */
export async function startServer(kind: Kind, port: number, password = PASSWORD, state = newState()) {
  const cwd = join(import.meta.dir, "..");
  const child = kind === "Bun"
    ? Bun.spawn(["bun", "src/server.ts"], { cwd, stdout: "pipe", stderr: "pipe",
      env: { ...process.env, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`, DATA_DIR: state, ADMIN_PASSWORD: password } })
    : Bun.spawn(["bunx", "wrangler", "dev", "--local", "--port", String(port), "--inspector-port", String(port + 1),
      "--persist-to", state, "--show-interactive-dev-session=false", ...(password ? ["--var", `ADMIN_PASSWORD:${password}`] : [])],
      { cwd, env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdout: "pipe", stderr: "pipe" });
  const url = `http://127.0.0.1:${port}`;
  const stop = async (keep = false) => { child.kill(); await child.exited; if (!keep) rmSync(state, { recursive: true, force: true }); };
  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    if (await fetch(`${url}/api/session`).then((r) => r.ok, () => false)) return { url, stop };
    await Bun.sleep(200);
  }
  child.kill();
  throw new Error(`Server did not start: ${await new Response(child.stdout).text()}${await new Response(child.stderr).text()}`);
}

/** The owner's page, without a browser. */
export function owner(url: string) {
  let cookie = "";
  return async (action: string, body?: object, headers: Record<string, string> = {}) => {
    const response = await fetch(`${url}/api/${action}`, body === undefined ? { headers: { cookie } }
      : { method: "POST", headers: { origin: url, "content-type": "application/json", cookie, ...headers }, body: JSON.stringify(body) });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!;
    return { status: response.status, setCookie: set, body: await response.json() as any };
  };
}
