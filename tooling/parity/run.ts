// Differential parity harness CLI.
//
// Boots the legacy Bun backend and the Rust backend against two copies of the
// same SQLite snapshot, seeds identical fixtures through the management API,
// runs the request matrix and diffs normalized responses.
//
// Usage: bun tooling/parity/run.ts [options]

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SideClient } from "./client.ts";
import { diffValues, renderReport } from "./compare.ts";
import { type MockUpstream, startMockUpstream } from "./mock-upstream.ts";
import { normalize, normalizeSse } from "./normalize.ts";
import { type RunningBackend, startBackend } from "./process.ts";
import { runSteps } from "./runner.ts";
import { createScenario } from "./scenario.ts";
import { copySnapshot, prepareSnapshot } from "./snapshot.ts";
import type { Comparison, Step, StepResult } from "./types.ts";

interface CliOptions {
  update: boolean;
  goldenMode: boolean;
  goldenPath: string;
  reportPath: string | null;
  filter: string | null;
  keep: boolean;
  legacyPort: number;
  rustPort: number;
  bootTimeoutMs: number;
  snapshotPath: string | null;
  rustBin: string | null;
  legacyEntry: string | null;
  verbose: boolean;
}

interface GoldenStep {
  status: number;
  body: unknown;
}

interface GoldenFile {
  version: 1;
  generatedAt: string;
  steps: Record<string, GoldenStep>;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const defaultGoldenPath = join(repoRoot, "tooling/parity/golden.json");
const defaultLegacyEntry = join(repoRoot, "src/index.ts");
const sharedJwtSecret = "parity-harness-shared-secret-0123456789abcdef";

function usage(): string {
  return `Neko-Router differential parity harness

Usage: bun tooling/parity/run.ts [options]

Options:
  --snapshot <path>     SQLite database to copy for both backends (default: fresh empty DB)
  --legacy-port <n>     Port for the Bun backend (default: 3100)
  --rust-port <n>       Port for the Rust backend (default: 3200)
  --legacy-entry <p>    Entry file for the Bun backend (default: src/index.ts)
  --rust-bin <path>     Rust binary (default: backend/target/{debug,release}/neko-router)
  --filter <text>       Only compare steps whose name contains <text> (all steps still run)
  --report <path>       Write the readable report to a file as well
  --update              Refresh tooling/parity/golden.json from the legacy backend
  --golden [path]       Compare the Rust backend against a golden snapshot (no Bun backend)
  --keep                Keep the temporary work directory
  --boot-timeout <ms>   Backend boot timeout (default: 60000)
  --verbose             Print every request as it runs
  --help                Show this help
`;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    update: false,
    goldenMode: false,
    goldenPath: defaultGoldenPath,
    reportPath: null,
    filter: null,
    keep: false,
    legacyPort: Number(process.env.PARITY_LEGACY_PORT ?? 3100),
    rustPort: Number(process.env.PARITY_RUST_PORT ?? 3200),
    bootTimeoutMs: Number(process.env.PARITY_BOOT_TIMEOUT_MS ?? 60_000),
    snapshotPath: null,
    rustBin: null,
    legacyEntry: null,
    verbose: false,
  };

  const takeValue = (index: number, inline: string | undefined, flag: string): [string, number] => {
    if (inline !== undefined) return [inline, index];
    const next = argv[index + 1];
    if (next === undefined) throw new Error(`Missing value for ${flag}`);
    return [next, index + 1];
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    if (!arg.startsWith("--")) throw new Error(`Unexpected argument: ${arg}`);
    const equals = arg.indexOf("=");
    const flag = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
    const inline = equals === -1 ? undefined : arg.slice(equals + 1);

    switch (flag) {
      case "update":
        options.update = true;
        break;
      case "golden": {
        options.goldenMode = true;
        if (inline !== undefined) {
          options.goldenPath = resolve(inline);
        } else if (argv[index + 1] && !argv[index + 1]!.startsWith("--")) {
          options.goldenPath = resolve(argv[index + 1]!);
          index++;
        }
        break;
      }
      case "report": {
        const [value, next] = takeValue(index, inline, "--report");
        options.reportPath = resolve(value);
        index = next;
        break;
      }
      case "filter": {
        const [value, next] = takeValue(index, inline, "--filter");
        options.filter = value;
        index = next;
        break;
      }
      case "snapshot": {
        const [value, next] = takeValue(index, inline, "--snapshot");
        options.snapshotPath = resolve(value);
        index = next;
        break;
      }
      case "rust-bin": {
        const [value, next] = takeValue(index, inline, "--rust-bin");
        options.rustBin = resolve(value);
        index = next;
        break;
      }
      case "legacy-entry": {
        const [value, next] = takeValue(index, inline, "--legacy-entry");
        options.legacyEntry = resolve(value);
        index = next;
        break;
      }
      case "legacy-port": {
        const [value, next] = takeValue(index, inline, "--legacy-port");
        options.legacyPort = Number(value);
        index = next;
        break;
      }
      case "rust-port": {
        const [value, next] = takeValue(index, inline, "--rust-port");
        options.rustPort = Number(value);
        index = next;
        break;
      }
      case "boot-timeout": {
        const [value, next] = takeValue(index, inline, "--boot-timeout");
        options.bootTimeoutMs = Number(value);
        index = next;
        break;
      }
      case "keep":
        options.keep = true;
        break;
      case "verbose":
        options.verbose = true;
        break;
      case "help":
        console.log(usage());
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option: --${flag}`);
    }
  }

  if (options.update && options.goldenMode) {
    throw new Error("--update and --golden cannot be combined");
  }
  if (options.legacyPort === options.rustPort) {
    throw new Error("--legacy-port and --rust-port must be different");
  }
  for (const [name, value] of [
    ["--legacy-port", options.legacyPort],
    ["--rust-port", options.rustPort],
    ["--boot-timeout", options.bootTimeoutMs],
  ] as const) {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`Invalid value for ${name}`);
  }
  return options;
}

function resolveRustBinary(options: CliOptions): string {
  const candidates = [
    options.rustBin,
    process.env.RUST_BIN ? resolve(process.env.RUST_BIN) : null,
    join(repoRoot, "backend/target/debug/neko-router"),
    join(repoRoot, "backend/target/release/neko-router"),
  ].filter((candidate): candidate is string => Boolean(candidate));

  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      `Rust binary not found. Build it first:\n  cargo build --manifest-path backend/Cargo.toml\nTried: ${candidates.join(", ")}`,
    );
  }
  return found;
}

function comparableBody(step: Step, body: unknown): unknown {
  return step.stream ? normalizeSse(body, step.normalize) : normalize(body, step.normalize);
}

function loadGolden(path: string): GoldenFile {
  if (!existsSync(path)) throw new Error(`Golden snapshot not found: ${path}`);
  const parsed = JSON.parse(readFileSync(path, "utf8")) as GoldenFile;
  if (parsed.version !== 1 || typeof parsed.steps !== "object") {
    throw new Error(`Unsupported golden snapshot format: ${path}`);
  }
  return parsed;
}

function writeGolden(
  path: string,
  results: Map<string, StepResult>,
  stepsByName: Map<string, Step>,
): void {
  const steps: Record<string, GoldenStep> = {};
  for (const [name, result] of results) {
    const step = stepsByName.get(name);
    steps[name] = {
      status: result.status,
      // Store normalized bodies so tokens, keys and timestamps never end up
      // in a committed golden snapshot.
      body: step ? comparableBody(step, result.body) : result.body,
    };
  }
  const golden: GoldenFile = {
    version: 1,
    generatedAt: new Date().toISOString(),
    steps,
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(golden, null, 2)}\n`);
}

function buildComparisons(options: {
  steps: Step[];
  legacyResults: Map<string, StepResult> | null;
  golden: GoldenFile | null;
  rustResults: Map<string, StepResult>;
  rustError?: string;
  filter: string | null;
}): Comparison[] {
  const comparisons: Comparison[] = [];

  for (const step of options.steps) {
    if (options.filter && !step.name.includes(options.filter)) continue;

    const expected: GoldenStep | undefined = options.golden
      ? options.golden.steps[step.name]
      : (() => {
          const result = options.legacyResults?.get(step.name);
          return result ? { status: result.status, body: result.body } : undefined;
        })();
    const actual = options.rustResults.get(step.name);

    if (!expected) {
      comparisons.push({
        name: step.name,
        group: step.group,
        status: "blocked",
        diffs: [],
        note: options.golden ? "missing from golden snapshot" : "legacy side produced no result",
      });
      continue;
    }
    if (!actual) {
      comparisons.push({
        name: step.name,
        group: step.group,
        status: "blocked",
        legacyStatus: expected.status,
        diffs: [],
        note: options.rustError ?? "rust side produced no result",
      });
      continue;
    }

    // Golden snapshots are stored already normalized; live results are not.
    const expectedBody = options.golden ? expected.body : comparableBody(step, expected.body);
    const actualBody = comparableBody(step, actual.body);
    const diffs = diffValues(expectedBody, actualBody);
    const statusMatches = expected.status === actual.status;

    comparisons.push({
      name: step.name,
      group: step.group,
      status: statusMatches && diffs.length === 0 ? "pass" : "fail",
      legacyStatus: expected.status,
      rustStatus: actual.status,
      diffs,
      note: !statusMatches && diffs.length === 0 ? "status mismatch only" : undefined,
    });
  }

  return comparisons;
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const golden = options.goldenMode ? loadGolden(options.goldenPath) : null;
  const runDir = mkdtempSync(join(tmpdir(), "neko-parity-"));
  const legacyDb = join(runDir, "legacy.db");
  const rustDb = join(runDir, "rust.db");

  let mock: MockUpstream | null = null;
  let legacy: RunningBackend | null = null;
  let rust: RunningBackend | null = null;

  try {
    mock = await startMockUpstream();
    const snapshot = await prepareSnapshot({
      runDir,
      sourcePath: options.snapshotPath ?? undefined,
    });
    copySnapshot(snapshot.snapshotPath, legacyDb);
    copySnapshot(snapshot.snapshotPath, rustDb);

    const commonEnv = (port: number, dbPath: string): Record<string, string> => ({
      PORT: String(port),
      HOST: "127.0.0.1",
      DB_PATH: dbPath,
      JWT_SECRET: sharedJwtSecret,
      TELEMETRY_RETENTION_HOURS: "0",
      NODE_ENV: "test",
      CORS_ORIGINS: "",
      SETUP_TOKEN: "",
      TOOLS_ALLOW_PRIVATE_HOSTS: "1",
      RUST_LOG: process.env.RUST_LOG ?? "info",
    });

    if (!options.goldenMode) {
      const legacyEntry = options.legacyEntry ?? defaultLegacyEntry;
      if (!existsSync(legacyEntry)) throw new Error(`Legacy entry not found: ${legacyEntry}`);
      legacy = await startBackend({
        name: "legacy (Bun/Elysia)",
        command: process.env.BUN_BIN ?? "bun",
        args: [legacyEntry],
        cwd: runDir,
        env: commonEnv(options.legacyPort, legacyDb),
        port: options.legacyPort,
        logPath: join(runDir, "legacy.log"),
        bootTimeoutMs: options.bootTimeoutMs,
      });
    }

    rust = await startBackend({
      name: "rust (actix-web)",
      command: resolveRustBinary(options),
      args: [],
      cwd: runDir,
      env: commonEnv(options.rustPort, rustDb),
      port: options.rustPort,
      logPath: join(runDir, "rust.log"),
      bootTimeoutMs: options.bootTimeoutMs,
    });

    const scenario = createScenario({ mockBaseUrl: mock.url });
    const steps = [...scenario.setup, ...scenario.matrix];

    const onStep = options.verbose
      ? (side: string, step: Step, result: StepResult | null, error?: string) => {
          const status = result ? String(result.status) : "ERR";
          console.error(
            `[${side}] ${step.method} ${step.path} -> ${status}${error ? ` (${error})` : ""}`,
          );
        }
      : undefined;

    let legacyResults: Map<string, StepResult> | null = null;
    let legacyError: string | undefined;
    if (legacy) {
      const client = new SideClient("legacy", legacy.baseUrl, { mockBaseUrl: mock.url });
      const run = await runSteps(client, steps, { onStep });
      legacyResults = run.results;
      legacyError = run.error;
      if (run.error) console.error(`legacy: ${run.error}`);
    }

    const rustClient = new SideClient("rust", rust.baseUrl, { mockBaseUrl: mock.url });
    const rustRun = await runSteps(rustClient, steps, { onStep });
    if (rustRun.error) console.error(`rust: ${rustRun.error}`);

    if (options.update) {
      if (!legacyResults || legacyError) {
        throw new Error(
          `Cannot update the golden snapshot: legacy run was incomplete${legacyError ? ` (${legacyError})` : ""}`,
        );
      }
      writeGolden(
        options.goldenPath,
        legacyResults,
        new Map(steps.map((step) => [step.name, step])),
      );
      console.error(`Wrote golden snapshot: ${options.goldenPath}`);
    }

    const comparisons = buildComparisons({
      steps,
      legacyResults,
      golden,
      rustResults: rustRun.results,
      rustError: rustRun.error,
      filter: options.filter,
    });

    const report = renderReport(comparisons, {
      mode: options.goldenMode
        ? "golden snapshot"
        : options.update
          ? "live (golden snapshot updated)"
          : "live",
      legacyLabel: options.goldenMode
        ? `golden: ${options.goldenPath}`
        : `http://127.0.0.1:${options.legacyPort}`,
      rustLabel: `http://127.0.0.1:${options.rustPort}`,
      mockUpstream: mock.url,
      snapshotSource: snapshot.description,
      workDir: runDir,
      legacyLog: legacy?.logPath,
      rustLog: rust.logPath,
    });

    process.stdout.write(report);
    if (options.reportPath) {
      mkdirSync(dirname(options.reportPath), { recursive: true });
      writeFileSync(options.reportPath, report);
      console.error(`Report written to ${options.reportPath}`);
    }

    const failed = comparisons.some(
      (comparison) => comparison.status === "fail" || comparison.status === "blocked",
    );
    return failed ? 1 : 0;
  } finally {
    await rust?.stop().catch(() => undefined);
    await legacy?.stop().catch(() => undefined);
    await mock?.close().catch(() => undefined);
    if (!options.keep) rmSync(runDir, { recursive: true, force: true });
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(
      `parity harness failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
