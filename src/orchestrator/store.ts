import { Database } from "bun:sqlite";
import { chmodSync, closeSync, constants, fchmodSync, openSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { CouncilRun, RunResult } from "../types";

const roomKey = "COALESCE(json_extract(state, '$.threadId'), id)";

export class RunStore {
  private readonly db: Database;
  private readonly revisions = new WeakMap<RunResult, number>();

  constructor(path = "ai-council.sqlite") {
    if (path !== ":memory:") {
      const fd = openSync(path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
      try {
        fchmodSync(fd, 0o600);
      } finally {
        closeSync(fd);
      }
    }
    this.db = new Database(path, { strict: true });
    if (path !== ":memory:") chmodSync(path, 0o600);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA temp_store = MEMORY;
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        state TEXT NOT NULL
      );
    `);
  }

  save(run: RunResult): void {
    const state = JSON.stringify(run);
    const revision = this.revisions.get(run);
    if (revision === undefined) {
      this.db.query("INSERT INTO runs VALUES (?, 0, ?)").run(run.runId, state);
    } else {
      const result = this.db.query(
        "UPDATE runs SET state = ?, revision = revision + 1 WHERE id = ? AND revision = ?",
      ).run(state, run.runId, revision);
      if (!result.changes) throw new Error(`Run ${run.runId} changed while it was open`);
    }
    this.revisions.set(run, (revision ?? -1) + 1);
  }

  load(runId: string): RunResult | null {
    const row = this.db.query<{ state: string; revision: number }, [string]>(
      "SELECT state, revision FROM runs WHERE id = ?",
    ).get(runId);
    if (!row) return null;
    const run: RunResult = JSON.parse(row.state);
    this.revisions.set(run, row.revision);
    return run;
  }

  history(limit: number): RunResult[] {
    return this.db.query<{ state: string }, [number]>(
      "SELECT state FROM runs ORDER BY json_extract(state, '$.createdAt') DESC, rowid DESC LIMIT ?",
    ).all(limit).map(({ state }) => JSON.parse(state));
  }

  threadHistory(limit: number): RunResult[] {
    return this.db.query<{ state: string }, [number]>(`
      WITH turns AS (
        SELECT rowid AS seq, state, ${roomKey} AS room, json_extract(state, '$.createdAt') AS created FROM runs
      )
      SELECT state FROM turns WHERE room IN (
        SELECT room FROM (
          SELECT room, created, seq, row_number() OVER (PARTITION BY room ORDER BY created DESC, seq DESC) AS position
          FROM turns
        ) WHERE position = 1 ORDER BY created DESC, seq DESC LIMIT ?
      ) ORDER BY created DESC, seq DESC
    `).all(limit).map(({ state }) => JSON.parse(state));
  }

  renameThread(id: string, title: string): void {
    validateId(id);
    const update = title.trim() ? "json_set(state, '$.title', ?)" : "json_remove(state, '$.title')";
    const args = title.trim() ? [title.trim(), id] : [id];
    this.db.query(`UPDATE runs SET state = ${update}, revision = revision + 1 WHERE ${roomKey} = ?`).run(...args);
  }

  deleteThread(id: string): boolean {
    validateId(id);
    return this.db.query(`DELETE FROM runs WHERE ${roomKey} = ?`).run(id).changes > 0;
  }

  deleteRun(id: string): boolean {
    validateId(id);
    return this.db.query("DELETE FROM runs WHERE id = ?").run(id).changes > 0;
  }

  close(): void {
    this.db.close();
  }
}

function validateId(id: string) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new Error("Invalid run ID");
  }
}

function setTitle(run: CouncilRun, title: string) {
  const trimmed = title.trim();
  if (trimmed) run.title = trimmed;
  else delete run.title;
}

// The app uses SQLite. Directory callers store one <id>.json per run.
export async function renameRun(dir: string | RunStore, id: string, title: string): Promise<CouncilRun | null> {
  validateId(id);
  if (dir instanceof RunStore) {
    const run = dir.load(id);
    if (!run) return null;
    setTitle(run, title);
    dir.save(run); // Atomic revision-checked update.
    return run;
  }

  const path = join(dir, id + ".json");
  const input = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!input) return null;
  let run: CouncilRun;
  try {
    run = JSON.parse(await input.readFile("utf8"));
  } finally {
    await input.close();
  }
  setTitle(run, title);
  const temp = path + "." + randomUUID() + ".tmp";
  const output = await open(temp, "wx", 0o600);
  try {
    try {
      await output.writeFile(JSON.stringify(run));
    } finally {
      await output.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
  return run;
}

export async function deleteRun(dir: string | RunStore, id: string): Promise<boolean> {
  if (dir instanceof RunStore) return dir.deleteRun(id);
  validateId(id);
  try {
    await unlink(join(dir, id + ".json"));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
