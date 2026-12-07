import { Elysia, t } from "elysia";
import { eq } from "drizzle-orm";
import { authMiddleware } from "../middleware/auth";
import { db } from "../db";
import { clientKeys, type ClientKey } from "../db/schema";
import {
  proxyOpenAIChatCompletions,
  proxyAnthropicMessages,
} from "../services/proxy";

function loadClientKey(id: string): ClientKey | null {
  if (!id) return null;
  return db.select().from(clientKeys).where(eq(clientKeys.id, id)).get() || null;
}

function proxyHeaders(request: Request): Headers {
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  headers.delete("x-api-key");
  headers.delete("x-router-key");
  // The playground rebuilds the JSON payload, so the original length/host
  // headers no longer describe the outgoing request.
  headers.delete("content-length");
  headers.delete("host");
  return headers;
}

const keyIdBody = {
  clientKeyId: t.String({ minLength: 1 }),
};

export const playgroundRoutes = new Elysia({ prefix: "/api/playground" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, set }) => {
    if (!isAdmin) {
      set.status = 403;
      return { error: "Dashboard session required" };
    }
  })
  .get("/bootstrap", () => {
    const keys = db
      .select()
      .from(clientKeys)
      .all()
      .map((key) => ({
        id: key.id,
        name: key.name,
        isActive: Boolean(key.isActive),
        rateLimit: key.rateLimit,
        tokenLimit: key.tokenLimit,
        usedTokens: key.usedTokens,
        allowedProviders: key.allowedProviders,
        isFollowUpstream: Boolean(key.isFollowUpstream),
      }));

    return { success: true, keys };
  })
  .post(
    "/chat",
    async ({ request, body, set }) => {
      const clientKey = loadClientKey(body.clientKeyId);
      if (!clientKey || !clientKey.isActive) {
        set.status = 400;
        return { error: "Selected client key is missing or inactive" };
      }

      const messages = [...body.messages];
      if (body.system?.trim()) {
        messages.unshift({ role: "system", content: body.system.trim() });
      }

      const payload: Record<string, any> = {
        model: body.model,
        messages,
        stream: body.stream ?? true,
      };
      if (body.temperature !== undefined) payload.temperature = body.temperature;
      if (body.max_tokens !== undefined) payload.max_tokens = body.max_tokens;

      return proxyOpenAIChatCompletions(
        proxyHeaders(request),
        payload,
        clientKey,
        request.signal
      );
    },
    {
      body: t.Object({
        ...keyIdBody,
        model: t.String({ minLength: 1 }),
        messages: t.Array(t.Any()),
        system: t.Optional(t.String()),
        temperature: t.Optional(t.Number()),
        max_tokens: t.Optional(t.Number()),
        stream: t.Optional(t.Boolean()),
      }),
    }
  )
  .post(
    "/messages",
    async ({ request, body, set }) => {
      const clientKey = loadClientKey(body.clientKeyId);
      if (!clientKey || !clientKey.isActive) {
        set.status = 400;
        return { error: "Selected client key is missing or inactive" };
      }

      const headers = proxyHeaders(request);
      if (!headers.get("anthropic-version")) {
        headers.set("anthropic-version", "2023-06-01");
      }

      const payload: Record<string, any> = {
        model: body.model,
        messages: body.messages,
        max_tokens: body.max_tokens ?? 1024,
        stream: body.stream ?? true,
      };
      if (body.system?.trim()) payload.system = body.system.trim();
      if (body.temperature !== undefined) payload.temperature = body.temperature;

      return proxyAnthropicMessages(
        headers,
        payload,
        clientKey,
        request.signal
      );
    },
    {
      body: t.Object({
        ...keyIdBody,
        model: t.String({ minLength: 1 }),
        messages: t.Array(t.Any()),
        system: t.Optional(t.String()),
        max_tokens: t.Optional(t.Number()),
        temperature: t.Optional(t.Number()),
        stream: t.Optional(t.Boolean()),
      }),
    }
  );
