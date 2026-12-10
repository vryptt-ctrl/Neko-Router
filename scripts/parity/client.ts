// Minimal HTTP client used to drive one backend instance.

import type { Side, Step, StepResult } from "./types.ts";

export interface SseEvent {
  event: string | null;
  data: string;
  id?: string;
}

/** Parses an SSE body into an ordered list of events. */
export function parseSse(text: string): SseEvent[] {
  const events: SseEvent[] = [];
  let event: string | null = null;
  let data: string[] = [];
  let id: string | undefined;

  const flush = () => {
    if (data.length === 0 && event === null && id === undefined) return;
    events.push({ event, data: data.join("\n"), ...(id ? { id } : {}) });
    event = null;
    data = [];
    id = undefined;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine === "") {
      flush();
      continue;
    }
    if (rawLine.startsWith(":")) continue;

    const separator = rawLine.indexOf(":");
    const field = separator === -1 ? rawLine : rawLine.slice(0, separator);
    let value = separator === -1 ? "" : rawLine.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") event = value;
    else if (field === "data") data.push(value);
    else if (field === "id") id = value;
  }
  flush();
  return events;
}

export function interpolate(value: unknown, vars: Record<string, string>): unknown {
  if (typeof value === "string") {
    return value.replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (_match, name: string) => {
      const replacement = vars[name];
      if (replacement === undefined) {
        throw new Error(`Missing variable "${name}"`);
      }
      return replacement;
    });
  }
  if (Array.isArray(value)) return value.map((item) => interpolate(item, vars));
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      output[key] = interpolate(item, vars);
    }
    return output;
  }
  return value;
}

export function getPath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const segment of path.split(".")) {
    if (segment === "") continue;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
    if (current === undefined) return undefined;
  }
  return current;
}

function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms) as unknown as {
    unref?: () => void;
  };
  timer.unref?.();
  return controller.signal;
}

export class SideClient {
  readonly side: Side;
  readonly baseUrl: string;
  readonly vars: Record<string, string>;
  cookie: string | null = null;

  constructor(side: Side, baseUrl: string, vars: Record<string, string> = {}) {
    this.side = side;
    this.baseUrl = baseUrl;
    this.vars = { ...vars };
  }

  private authHeaders(step: Step): Record<string, string> {
    const headers: Record<string, string> = {};
    const mode = step.auth ?? "none";

    if (mode === "session") {
      if (this.cookie) headers.Cookie = this.cookie;
      if (this.vars.ownerToken) headers.Authorization = `Bearer ${this.vars.ownerToken}`;
    } else if (mode === "router") {
      if (!this.vars.routerKey) throw new Error("Missing routerKey for router authentication");
      headers["x-api-key"] = this.vars.routerKey;
    } else if (mode === "client") {
      if (!this.vars.clientKey) throw new Error("Missing clientKey for client authentication");
      headers.Authorization = `Bearer ${this.vars.clientKey}`;
    } else if (mode === "client-x") {
      if (!this.vars.clientKey) throw new Error("Missing clientKey for client authentication");
      headers["x-api-key"] = this.vars.clientKey;
    }

    return headers;
  }

  private captureCookie(headers: Record<string, string>): void {
    const raw = headers["set-cookie"];
    if (!raw) return;
    const match = /(?:^|,\s*)session=([^;]+)/.exec(raw);
    if (match?.[1]) this.cookie = `session=${match[1]}`;
  }

  async request(step: Step): Promise<StepResult> {
    const started = performance.now();
    const path = String(interpolate(step.path, this.vars));
    const url = new URL(path, this.baseUrl).toString();
    const headers: Record<string, string> = {
      ...this.authHeaders(step),
      ...((interpolate(step.headers ?? {}, this.vars) as Record<string, string>) ?? {}),
    };

    let body: string | undefined;
    if (step.body !== undefined) {
      body = JSON.stringify(interpolate(step.body, this.vars));
      headers["Content-Type"] ??= "application/json";
    }
    if (step.stream) headers.Accept ??= "text/event-stream";

    const response = await fetch(url, {
      method: step.method,
      headers,
      body,
      signal: timeoutSignal(30_000),
    });

    const rawBody = await response.text();
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    if (step.storeCookie !== false) this.captureCookie(responseHeaders);

    const contentType = responseHeaders["content-type"] ?? "";
    let parsedBody: unknown;
    if (step.stream && contentType.includes("text/event-stream")) {
      parsedBody = parseSse(rawBody);
    } else if (rawBody.length === 0) {
      parsedBody = null;
    } else {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = rawBody;
      }
    }

    for (const [name, expression] of Object.entries(step.capture ?? {})) {
      const value = expression.startsWith("$header.")
        ? responseHeaders[expression.slice("$header.".length).toLowerCase()]
        : getPath(parsedBody, expression);
      if (value === undefined) {
        throw new Error(
          `Could not capture "${name}" from ${step.name} (${expression}); status ${response.status}`,
        );
      }
      this.vars[name] = String(value);
    }

    return {
      name: step.name,
      status: response.status,
      headers: responseHeaders,
      body: parsedBody,
      rawBody,
      durationMs: Math.round(performance.now() - started),
    };
  }
}
