// The board on Cloudflare: a Worker in front of one Durable Object, which keeps the data.
import { DurableObject } from "cloudflare:workers";
import { handle } from "./app";
import { Board as Core, type Remote } from "./board";

export interface Env {
  BOARD: DurableObjectNamespace<Board>;
  ADMIN_PASSWORD?: string;
}

export class Board extends DurableObject<Env> {
  private core = new Core(this.ctx.storage.sql);
  run(name: keyof Core, args: unknown[]): unknown {
    return Reflect.apply(this.core[name], this.core, args);
  }
}

// Files in public/ are served before this runs.
export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const object = env.BOARD.get(env.BOARD.idFromName("main"));
    const board = new Proxy({}, { get: (_, name) => (...args: unknown[]) => object.run(name as keyof Core, args) }) as Remote<Core>;
    return handle(request, new URL(request.url), { board, admin: env.ADMIN_PASSWORD, address: request.headers.get("cf-connecting-ip") ?? "local" });
  },
};
