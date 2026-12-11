import { AlertTriangle, FlaskConical, KeyRound, RefreshCw, Trash2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiRequest,
  calculateTokenCost,
  type PlaygroundKeyInfo,
  type RouterModelItem,
  type RouterModelsResponse,
} from "../lib/api";
import { ChatPanel } from "./playground/ChatPanel";
import { ConfigPanel } from "./playground/ConfigPanel";
import { createStreamBuffer, extractErrorMessage, readSSE, uid } from "./playground/stream";
import type { ChatMessage, Protocol } from "./playground/types";
import { Button, Card, EmptyState, Skeleton } from "./ui";

export const PlaygroundTab: React.FC = () => {
  const [keys, setKeys] = useState<PlaygroundKeyInfo[]>([]);
  const [keyId, setKeyId] = useState("");
  const [models, setModels] = useState<RouterModelItem[]>([]);
  const [modelId, setModelId] = useState("");
  const [protocol, setProtocol] = useState<Protocol>("openai");

  const [system, setSystem] = useState("");
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [stream, setStream] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadingSetup, setLoadingSetup] = useState(true);
  const [loadingModels, setLoadingModels] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiRequest<{ keys: PlaygroundKeyInfo[] }>("/api/playground/bootstrap");
        setKeys(res.keys || []);
        const firstActive = (res.keys || []).find((k) => k.isActive);
        if (firstActive) setKeyId(firstActive.id);
      } catch (e: any) {
        setError(e.message || "Failed to load playground configuration");
      } finally {
        setLoadingSetup(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!keyId) {
      setModels([]);
      setModelId("");
      return;
    }

    let cancelled = false;
    setLoadingModels(true);
    apiRequest<RouterModelsResponse>(`/api/models?keyId=${encodeURIComponent(keyId)}`)
      .then((res) => {
        if (cancelled) return;
        const list = res.models || [];
        setModels(list);
        setModelId((prev) => (prev && list.some((m) => m.id === prev) ? prev : list[0]?.id || ""));
      })
      .catch((e: any) => {
        if (!cancelled) setError(e.message || "Failed to load models");
      })
      .finally(() => {
        if (!cancelled) setLoadingModels(false);
      });

    return () => {
      cancelled = true;
    };
  }, [keyId]);

  // Abort an in-flight completion when the tab unmounts (e.g. switching tabs).
  useEffect(() => () => abortRef.current?.abort(), []);

  const selectedKey = keys.find((k) => k.id === keyId);
  const selectedModel = models.find((m) => m.id === modelId);

  const updateAssistant = useCallback((id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch, meta: { ...m.meta, ...patch.meta } } : m)),
    );
  }, []);

  const runCompletion = async (history: ChatMessage[]) => {
    if (!keyId || !modelId || busy) return;

    setError("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantId = uid();
    setMessages([...history, { id: assistantId, role: "assistant", content: "", pending: true }]);

    // Coalesce streamed chunks into one state update per frame instead of one per token.
    const streamBuffer = createStreamBuffer((chunks) => {
      setMessages((prev) =>
        prev.map((m) => {
          const chunk = chunks.get(m.id);
          return chunk ? { ...m, content: m.content + chunk } : m;
        }),
      );
    });
    const appendAssistant = (id: string, chunk: string) => streamBuffer.append(id, chunk);

    const apiMessages = history.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const endpoint = protocol === "openai" ? "/api/playground/chat" : "/api/playground/messages";
    const payload =
      protocol === "openai"
        ? {
            clientKeyId: keyId,
            model: modelId,
            messages: apiMessages,
            system: system.trim() || undefined,
            temperature,
            max_tokens: maxTokens,
            stream,
          }
        : {
            clientKeyId: keyId,
            model: modelId,
            messages: apiMessages,
            system: system.trim() || undefined,
            temperature,
            max_tokens: maxTokens,
            stream,
          };

    const startedAt = performance.now();
    let firstTokenAt: number | null = null;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let finished = false;

    const markFirstToken = () => {
      if (firstTokenAt === null) firstTokenAt = performance.now();
    };

    const finalize = () => {
      if (finished) return;
      finished = true;
      // Make sure buffered text lands before the final metadata patch.
      streamBuffer.flush();
      const endedAt = performance.now();
      const latencyMs = Math.round(endedAt - startedAt);
      const ttftMs = firstTokenAt !== null ? Math.round(firstTokenAt - startedAt) : undefined;
      const tps =
        completionTokens && firstTokenAt !== null
          ? completionTokens / Math.max(0.001, (endedAt - firstTokenAt) / 1000)
          : undefined;
      const cost =
        completionTokens !== undefined
          ? calculateTokenCost(modelId, promptTokens || 0, completionTokens || 0)
          : undefined;

      updateAssistant(assistantId, {
        pending: false,
        meta: {
          latencyMs,
          ttftMs,
          promptTokens,
          completionTokens,
          tps,
          cost,
        },
      });
    };

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        let payloadErr: any = null;
        try {
          payloadErr = JSON.parse(text);
        } catch (_e) {}
        throw new Error(extractErrorMessage(payloadErr, text || `HTTP ${res.status}`));
      }

      const contentType = res.headers.get("content-type") || "";
      if (stream && contentType.includes("text/event-stream")) {
        await readSSE(res, (_event, data) => {
          if (data === "[DONE]") return;
          let json: any;
          try {
            json = JSON.parse(data);
          } catch (_e) {
            return;
          }

          if (protocol === "openai") {
            if (json.error) {
              throw new Error(extractErrorMessage(json, "Upstream streaming error"));
            }
            const delta = json.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta) {
              markFirstToken();
              appendAssistant(assistantId, delta);
            }
            if (json.usage) {
              promptTokens = json.usage.prompt_tokens ?? promptTokens;
              completionTokens = json.usage.completion_tokens ?? completionTokens;
            }
          } else {
            if (json.type === "error") {
              throw new Error(json.error?.message || "Anthropic streaming error");
            }
            if (json.type === "message_start") {
              promptTokens = json.message?.usage?.input_tokens ?? promptTokens;
              completionTokens = json.message?.usage?.output_tokens ?? completionTokens;
            }
            if (json.type === "content_block_delta") {
              const text = json.delta?.text;
              if (typeof text === "string" && text) {
                markFirstToken();
                appendAssistant(assistantId, text);
              }
            }
            if (json.type === "message_delta") {
              completionTokens = json.usage?.output_tokens ?? completionTokens;
            }
          }
        });
      } else {
        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch (_e) {
          json = null;
        }

        if (!json) {
          throw new Error(text || "Empty response from upstream");
        }
        if (json.error) {
          throw new Error(extractErrorMessage(json, "Upstream error"));
        }

        if (protocol === "openai") {
          const content = json.choices?.[0]?.message?.content;
          if (typeof content === "string" && content) {
            markFirstToken();
            appendAssistant(assistantId, content);
          }
          promptTokens = json.usage?.prompt_tokens ?? promptTokens;
          completionTokens = json.usage?.completion_tokens ?? completionTokens;
        } else {
          const content = Array.isArray(json.content)
            ? json.content
                .filter((c: any) => c?.type === "text")
                .map((c: any) => c.text)
                .join("")
            : "";
          if (content) {
            markFirstToken();
            appendAssistant(assistantId, content);
          }
          promptTokens = json.usage?.input_tokens ?? promptTokens;
          completionTokens = json.usage?.output_tokens ?? completionTokens;
        }
      }

      finalize();
    } catch (e: any) {
      if (e?.name === "AbortError") {
        streamBuffer.flush();
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, pending: false, content: `${m.content}\n\n[stopped]` }
              : m,
          ),
        );
      } else {
        streamBuffer.flush();
        const message = e?.message || "Request failed";
        setError(message);
        updateAssistant(assistantId, {
          pending: false,
          content: message,
        });
      }
    } finally {
      streamBuffer.dispose();
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleSend = () => {
    try {
      const content = input.trim();
      if (!content || busy || !keyId || !modelId) return;
      const userMessage: ChatMessage = { id: uid(), role: "user", content };
      const history = [...messages, userMessage];
      setInput("");
      void runCompletion(history);
    } catch (e: any) {
      setError(e?.message || "Failed to send message");
    }
  };

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleClear = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setError("");
  }, []);

  const handleRegenerate = () => {
    if (busy) return;
    const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
    if (!lastAssistant) return;
    const history = messages.filter((m) => m.id !== lastAssistant.id);
    if (!history.some((m) => m.role === "user")) return;
    void runCompletion(history);
  };

  const handleProtocolChange = (next: Protocol) => {
    if (next === protocol) return;
    abortRef.current?.abort();
    setProtocol(next);
    setMessages([]);
    setError("");
  };

  const canSend = Boolean(input.trim() && keyId && modelId && !busy);

  if (loadingSetup) {
    return (
      <div className="max-w-6xl mx-auto space-y-4" aria-busy="true">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3 w-80 max-w-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="h-8 w-16 rounded-md" />
          </div>
        </div>

        {/* Configuration panel */}
        <div className="skeuo-card p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-8 w-64 max-w-full rounded-md" />
            <Skeleton className="h-8 w-48 max-w-full rounded-md" />
            <Skeleton className="h-8 flex-1 min-w-[200px] rounded-md" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-16 w-full rounded-md" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-4 w-full" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-8 w-full rounded-md" />
              </div>
              <Skeleton className="h-3 w-32 col-span-2" />
            </div>
          </div>
        </div>

        {/* Chat panel */}
        <div className="skeuo-card flex flex-col h-[52vh] min-h-[320px]">
          <div className="flex-1 p-4 space-y-3">
            <Skeleton className="h-16 w-2/3 rounded-lg" />
            <Skeleton className="h-10 w-1/2 rounded-lg ml-auto" />
            <Skeleton className="h-24 w-3/4 rounded-lg" />
          </div>
          <div className="p-3 border-t border-line flex items-end gap-2">
            <Skeleton className="h-14 flex-1 rounded-md" />
            <Skeleton className="h-9 w-20 rounded-md" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-fg flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-success-fg" />
            Playground
          </h1>
          <p className="text-xs text-fg-subtle">
            Test models through the router. Requests are not saved anywhere.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleRegenerate}
            disabled={busy || !messages.some((m) => m.role === "assistant")}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Regenerate
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleClear}
            disabled={messages.length === 0}
            className="text-danger-fg"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {keys.length === 0 ? (
        <Card>
          <EmptyState
            className="p-8"
            icon={<KeyRound className="w-8 h-8" />}
            title="No client key available"
            description="Create a client key in Endpoint & Keys first, then come back here."
            action={
              <a
                href="/keys"
                className="inline-flex px-4 py-2 rounded-md skeuo-btn-primary text-xs font-semibold"
              >
                Go to Endpoint & Keys
              </a>
            }
          />
        </Card>
      ) : (
        <>
          {/* Configuration */}
          <ConfigPanel
            protocol={protocol}
            onProtocolChange={handleProtocolChange}
            keys={keys}
            keyId={keyId}
            onKeyChange={setKeyId}
            selectedKey={selectedKey}
            models={models}
            modelId={modelId}
            onModelChange={setModelId}
            loadingModels={loadingModels}
            selectedModel={selectedModel}
            system={system}
            onSystemChange={setSystem}
            temperature={temperature}
            onTemperatureChange={setTemperature}
            maxTokens={maxTokens}
            onMaxTokensChange={setMaxTokens}
            stream={stream}
            onStreamChange={setStream}
          />

          <ChatPanel
            messages={messages}
            selectedModel={selectedModel}
            input={input}
            onInputChange={setInput}
            onSend={handleSend}
            onStop={handleStop}
            busy={busy}
            canSend={canSend}
          />
        </>
      )}
    </div>
  );
};
