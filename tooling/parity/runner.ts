// Executes a step list against one backend and records the results.

import type { SideClient } from "./client.ts";
import { normalize, normalizeSse } from "./normalize.ts";
import type { Side, SideRun, Step, StepResult } from "./types.ts";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function matchesStatus(status: number, expected: number | number[]): boolean {
  return Array.isArray(expected) ? expected.includes(status) : status === expected;
}

function expectedStatus(step: Step): number | number[] | null {
  if (step.expectStatus !== undefined) return step.expectStatus;
  if (step.required) return [200, 201, 202, 204];
  return null;
}

function previewBody(step: Step, result: StepResult): string {
  const body = step.stream
    ? normalizeSse(result.body, step.normalize)
    : normalize(result.body, step.normalize);
  const text = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return (text ?? "").slice(0, 500);
}

export interface RunStepsOptions {
  onStep?: (side: Side, step: Step, result: StepResult | null, error?: string) => void;
}

export async function runSteps(
  client: SideClient,
  steps: Step[],
  options: RunStepsOptions = {},
): Promise<SideRun> {
  const run: SideRun = { side: client.side, results: new Map(), blocked: [] };
  let aborted = false;

  for (const step of steps) {
    if (aborted) {
      run.blocked.push(step.name);
      continue;
    }

    let result: StepResult;
    try {
      result = await client.request(step);
      run.results.set(step.name, result);

      const expected = expectedStatus(step);
      if (expected !== null && !matchesStatus(result.status, expected)) {
        const message = `Unexpected status ${result.status} (expected ${String(expected)}): ${previewBody(step, result)}`;
        if (step.required) throw new Error(message);
        options.onStep?.(client.side, step, result, message);
      } else {
        options.onStep?.(client.side, step, result);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      options.onStep?.(client.side, step, null, message);
      if (step.required) {
        run.error = `Required step "${step.name}" failed: ${message}`;
        aborted = true;
      } else {
        // Keep a synthetic result so the comparison still reports something.
        run.results.set(step.name, {
          name: step.name,
          status: 0,
          headers: {},
          body: { transportError: message },
          rawBody: message,
          durationMs: 0,
        });
      }
    }

    if (step.settleMs && step.settleMs > 0) await sleep(step.settleMs);
  }

  return run;
}
