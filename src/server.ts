// The board on any computer that runs Bun. Put HTTPS in front of it: see "Other servers" in the README.
import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { handle } from "./app";
import { Board, type Remote } from "./board";

const { ADMIN_PASSWORD, PORT = "8787", HOST = "127.0.0.1", DATA_DIR = "data" } = process.env;
const address = new URL(process.env.PUBLIC_URL ?? `http://localhost:${PORT}`);
if (address.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(address.hostname)) {
  console.error("PUBLIC_URL must start with https://. Browsers only keep you signed in over HTTPS, and assistants need it too.");
  process.exit(1);
}

process.umask(0o077); // the database holds the assistants' secrets
mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(join(DATA_DIR, "board.sqlite"));
db.run("PRAGMA journal_mode = WAL");
const board = new Board({ exec: (query, ...values) => { const rows = db.query(query).all(...values); return { toArray: () => rows }; } }) as unknown as Remote<Board>;

const folder = join(import.meta.dir, "../public");
const files = new Set(readdirSync(folder, { recursive: true }).map((name) => `/${String(name).replaceAll("\\", "/")}`));
const headers = Object.fromEntries([...readFileSync(join(folder, "_headers"), "utf8").matchAll(/^\s+([\w-]+): (.+)$/gm)].map((match) => [match[1]!, match[2]!]));

/** A proxy on this computer or home network adds the visitor's address last. Anyone else could make that header up. */
function visitor(request: Request, from: string) {
  const near = /^(::1$|f[cd]|(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i.test(from);
  return (near && request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()) || from;
}

Bun.serve({
  port: Number(PORT), hostname: HOST, maxRequestBodySize: 65_536, development: false,
  async fetch(request, server) {
    const { pathname, search } = new URL(request.url);
    const path = pathname === "/" ? "/index.html" : pathname;
    if (request.method === "GET" && path !== "/_headers" && files.has(path) && path.includes(".")) {
      return new Response(Bun.file(join(folder, path)), { headers: { ...headers, "cache-control": /\.(webp|png)$/.test(path) ? "max-age=86400" : "no-cache" } });
    }
    return handle(request, new URL(pathname + search, address), { board, admin: ADMIN_PASSWORD, address: visitor(request, server.requestIP(request)?.address ?? "unknown") });
  },
  error(error) { console.error(error); return new Response("Something went wrong", { status: 500 }); },
});
console.log(`MoaChat Board: ${address.origin}`);
