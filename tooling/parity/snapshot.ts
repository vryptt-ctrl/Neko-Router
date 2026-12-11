// SQLite snapshot preparation.
//
// Both backends must run against their own COPY of the same database bytes:
// two writers on one file would make results non-deterministic. When a source
// database is supplied we snapshot it once (VACUUM INTO when possible), then
// copy that snapshot for each backend.

import { copyFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface SnapshotResult {
  snapshotPath: string;
  source: string;
  /** Human readable description for the report. */
  description: string;
}

async function vacuumInto(source: string, target: string): Promise<boolean> {
  if (existsSync(target)) rmSync(target, { force: true });

  // Bun's built-in SQLite is the preferred path when the harness runs on Bun.
  try {
    const moduleName = "bun:sqlite";
    const module: any = await import(moduleName);
    const database = new module.Database(source, { readonly: true });
    try {
      database.run("VACUUM INTO ?", [target]);
    } finally {
      database.close();
    }
    return existsSync(target);
  } catch {
    // fall through
  }

  // Fallback for environments with the sqlite3 CLI available.
  try {
    const { execFileSync } = await import("node:child_process");
    const escaped = target.replace(/'/g, "''");
    execFileSync("sqlite3", [source, `VACUUM INTO '${escaped}'`], { stdio: "ignore" });
    return existsSync(target);
  } catch {
    // fall through
  }

  if (existsSync(target)) rmSync(target, { force: true });
  return false;
}

function copyWithSidecars(source: string, target: string): void {
  copyFileSync(source, target);
  for (const suffix of ["-wal", "-shm"]) {
    if (existsSync(`${source}${suffix}`)) copyFileSync(`${source}${suffix}`, `${target}${suffix}`);
  }
}

export async function prepareSnapshot(options: {
  runDir: string;
  sourcePath?: string;
}): Promise<SnapshotResult> {
  const snapshotPath = join(options.runDir, "snapshot.db");
  const source = options.sourcePath;

  if (!source) {
    writeFileSync(snapshotPath, Buffer.alloc(0));
    return {
      snapshotPath,
      source: "<fresh empty database>",
      description: "fresh empty SQLite database (both backends migrate it independently)",
    };
  }

  if (!existsSync(source)) throw new Error(`Snapshot source does not exist: ${source}`);

  const vacuumed = await vacuumInto(source, snapshotPath);
  if (vacuumed) {
    return {
      snapshotPath,
      source,
      description: `${source} (snapshotted with VACUUM INTO)`,
    };
  }

  copyWithSidecars(source, snapshotPath);
  return {
    snapshotPath,
    source,
    description: `${source} (raw copy including -wal/-shm sidecars)`,
  };
}

export function copySnapshot(snapshotPath: string, targetPath: string): void {
  copyFileSync(snapshotPath, targetPath);
  for (const suffix of ["-wal", "-shm"]) {
    if (existsSync(`${snapshotPath}${suffix}`))
      copyFileSync(`${snapshotPath}${suffix}`, `${targetPath}${suffix}`);
  }
}
