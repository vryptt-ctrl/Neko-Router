import React, { useEffect, useRef, useState } from "react";
import {
  FlaskConical,
  Send,
  Square,
  Trash2,
  RefreshCw,
  Loader2,
  AlertTriangle,
  KeyRound,
  Cpu,
  Sparkles,
} from "lucide-react";
import {
  apiRequest,
  calculateTokenCost,
  formatCost,
  type PlaygroundKeyInfo,
  type RouterModelItem,
  type RouterModelsResponse,
} from "../lib/api";

type Protocol = "openai" | "anthropic";

interface ChatMeta {
  latencyMs?: number;
  ttftMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  tps?: number;
  cost?: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  meta?: ChatMeta;
}

let messageSeq = 0;
function uid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch (e) {
    // randomUUID is only available in secure contexts; fall through.
  }
  messageSeq += 1;
  return `msg_${Date.now().toString(36)}_${messageSeq.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function parseEventBlock(raw: string): { event: string; data: string } {
  let event = "";
  let data = "";
  for (const line of raw.split("\n")) {
    const clean = line.replace(/\r$/, "");
    if (clean.startsWith("event:")) event = clean.slice(6).trim();
    else if (clean.startsWith("data:")) data += clean.slice(5).trim();
  }
  return { event, data };
}

async function readSSE(
  res: Response,
  onEvent: (event: string, data: string) => void
): Promise<void> {
  if (!res.body) throw new Error("Streaming response has no body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let match = buffer.match(/\r?\n\r?\n/);
    while (match && match.index !== undefined) {
      const raw = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      const { event, data } = parseEventBlock(raw);
      if (data) onEvent(event, data);
      match = buffer.match(/\r?\n\r?\n/);
    }
  }

  if (buffer.trim()) {
    const { event, data } = parseEventBlock(buffer);
    if (data) onEvent(event, data);
  }
}

function extractErrorMessage(payload: any, fallback: string): string {
  return (
    payload?.error?.message ||
    payload?.message ||
    payload?.error?.error?.message ||
    fallback
  );
}

function renderContent(content: string): React.ReactNode {
  const parts = content.split("```");
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <pre
        key={index}
        className="mt-2 mb-2 p-3 rounded-md bg-surface-2 text-fg text-[11px] overflow-x-auto font-mono whitespace-pre"
      >
        {part.replace(/^\w+\n/, "")}
      </pre>
    ) : (
      <span key={index} className="whitespace-pre-wrap break-words">
        {part}
      </span>
    )
  );
}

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
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiRequest<{ keys: PlaygroundKeyInfo[] }>(
          "/api/playground/bootstrap"
        );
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
    apiRequest<RouterModelsResponse>(
      `/api/models?keyId=${encodeURIComponent(keyId)}`
    )
      .then((res) => {
        if (cancelled) return;
        const list = res.models || [];
        setModels(list);
        setModelId((prev) =>
          prev && list.some((m) => m.id === prev) ? prev : list[0]?.id || ""
        );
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

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const selectedKey = keys.find((k) => k.id === keyId);
  const selectedModel = models.find((m) => m.id === modelId);

  const updateAssistant = (id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === id
          ? { ...m, ...patch, meta: { ...m.meta, ...patch.meta } }
          : m
      )
    );
  };

  const appendAssistant = (id: string, chunk: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, content: m.content + chunk } : m
      )
    );
  };

  const runCompletion = async (history: ChatMessage[]) => {
    if (!keyId || !modelId || busy) return;

    setError("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantId = uid();
    setMessages([
      ...history,
      { id: assistantId, role: "assistant", content: "", pending: true },
    ]);

    const apiMessages = history.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const endpoint =
      protocol === "openai" ? "/api/playground/chat" : "/api/playground/messages";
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
      const endedAt = performance.now();
      const latencyMs = Math.round(endedAt - startedAt);
      const ttftMs =
        firstTokenAt !== null ? Math.round(firstTokenAt - startedAt) : undefined;
      const tps =
        completionTokens && firstTokenAt !== null
          ? completionTokens / Math.max(0.001, (endedAt - firstTokenAt) / 1000)
          : undefined;
      const cost =
        completionTokens !== undefined
          ? calculateTokenCost(
              modelId,
              promptTokens || 0,
              completionTokens || 0
            )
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
        } catch (e) {}
        throw new Error(
          extractErrorMessage(payloadErr, text || `HTTP ${res.status}`)
        );
      }

      const contentType = res.headers.get("content-type") || "";
      if (stream && contentType.includes("text/event-stream")) {
        await readSSE(res, (_event, data) => {
          if (data === "[DONE]") return;
          let json: any;
          try {
            json = JSON.parse(data);
          } catch (e) {
            return;
          }

          if (protocol === "openai") {
            if (json.error) {
              throw new Error(
                extractErrorMessage(json, "Upstream streaming error")
              );
            }
            const delta = json.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta) {
              markFirstToken();
              appendAssistant(assistantId, delta);
            }
            if (json.usage) {
              promptTokens = json.usage.prompt_tokens ?? promptTokens;
              completionTokens =
                json.usage.completion_tokens ?? completionTokens;
            }
          } else {
            if (json.type === "error") {
              throw new Error(
                json.error?.message || "Anthropic streaming error"
              );
            }
            if (json.type === "message_start") {
              promptTokens =
                json.message?.usage?.input_tokens ?? promptTokens;
              completionTokens =
                json.message?.usage?.output_tokens ?? completionTokens;
            }
            if (json.type === "content_block_delta") {
              const text = json.delta?.text;
              if (typeof text === "string" && text) {
                markFirstToken();
                appendAssistant(assistantId, text);
              }
            }
            if (json.type === "message_delta") {
              completionTokens =
                json.usage?.output_tokens ?? completionTokens;
            }
          }
        });
      } else {
        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch (e) {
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
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, pending: false, content: m.content + "\n\n[stopped]" }
              : m
          )
        );
      } else {
        const message = e?.message || "Request failed";
        setError(message);
        updateAssistant(assistantId, {
          pending: false,
          content: message,
        });
      }
    } finally {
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

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleClear = () => {
    abortRef.current?.abort();
    setMessages([]);
    setError("");
  };

  const handleRegenerate = () => {
    if (busy) return;
    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === "assistant");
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
      <div className="flex items-center justify-center h-64 text-fg-muted">
        <Loader2 className="w-6 h-6 animate-spin" />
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
          <button
            onClick={handleRegenerate}
            disabled={busy || !messages.some((m) => m.role === "assistant")}
            className="skeuo-btn px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Regenerate
          </button>
          <button
            onClick={handleClear}
            disabled={messages.length === 0}
            className="skeuo-btn px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 disabled:opacity-50 text-danger-fg"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {keys.length === 0 ? (
        <div className="skeuo-card p-8 text-center space-y-3">
          <KeyRound className="w-8 h-8 mx-auto text-fg-subtle" />
          <h3 className="text-sm font-semibold text-fg">
            No client key available
          </h3>
          <p className="text-xs text-fg-subtle">
            Create a client key in Endpoint & Keys first, then come back here.
          </p>
          <a
            href="/keys"
            className="inline-flex px-4 py-2 rounded-md skeuo-btn-primary text-xs font-semibold"
          >
            Go to Endpoint & Keys
          </a>
        </div>
      ) : (
        <>
          {/* Configuration */}
          <div className="skeuo-card p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-md overflow-hidden border border-line">
                <button
                  onClick={() => handleProtocolChange("openai")}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors ${ protocol === "openai" ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-3" }`}
                >
                  OpenAI Chat
                </button>
                <button
                  onClick={() => handleProtocolChange("anthropic")}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors ${ protocol === "anthropic" ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-3" }`}
                >
                  Anthropic Messages
                </button>
              </div>

              <select
                value={keyId}
                onChange={(e) => setKeyId(e.target.value)}
                className="px-3 py-1.5 rounded-md skeuo-inset text-xs text-fg max-w-[220px]"
              >
                {keys.map((k) => (
                  <option key={k.id} value={k.id} disabled={!k.isActive}>
                    {k.name} {k.isActive ? "" : "(inactive)"}
                  </option>
                ))}
              </select>

              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="px-3 py-1.5 rounded-md skeuo-inset text-xs text-fg max-w-[320px] flex-1 min-w-[200px]"
              >
                {loadingModels && <option value="">Loading models...</option>}
                {!loadingModels && models.length === 0 && (
                  <option value="">No models available for this key</option>
                )}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} · {m.provider} · {m.status}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">
                  System prompt
                </label>
                <textarea
                  value={system}
                  onChange={(e) => setSystem(e.target.value)}
                  rows={2}
                  placeholder="You are a helpful assistant..."
                  className="w-full px-3 py-2 rounded-md skeuo-inset text-xs text-fg resize-y"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-fg-subtle mb-1">
                    Temperature ({temperature})
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-fg-subtle mb-1">
                    Max tokens
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200000}
                    value={maxTokens}
                    onChange={(e) =>
                      setMaxTokens(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full px-3 py-2 rounded-md skeuo-inset text-xs text-fg"
                  />
                </div>
                <label className="col-span-2 flex items-center gap-2 text-[11px] text-fg-subtle cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stream}
                    onChange={(e) => setStream(e.target.checked)}
                  />
                  Stream response
                </label>
              </div>
            </div>

            {selectedModel && (
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-fg-subtle">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="w-3 h-3" />
                  {selectedModel.provider}
                </span>
                <span>·</span>
                <span>{selectedModel.status}</span>
                {selectedModel.capabilities?.tools && (
                  <>
                    <span>·</span>
                    <span>tools</span>
                  </>
                )}
                {selectedModel.capabilities?.vision && (
                  <>
                    <span>·</span>
                    <span>vision</span>
                  </>
                )}
                {selectedKey?.tokenLimit ? (
                  <>
                    <span>·</span>
                    <span>
                      quota {selectedKey.usedTokens.toLocaleString()}/
                      {selectedKey.tokenLimit.toLocaleString()}
                    </span>
                  </>
                ) : null}
              </div>
            )}
          </div>

          {/* Chat */}
          <div className="skeuo-card flex flex-col h-[52vh] min-h-[320px]">
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-3"
            >
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-fg-muted">
                  <Sparkles className="w-7 h-7" />
                  <p className="text-xs">
                    Send a message to start testing {selectedModel?.id || "a model"}.
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${ m.role === "user" ? "bg-surface-3 text-fg" : "skeuo-inset text-fg" }`}
                    >
                      <div className="text-[9px] uppercase tracking-wider opacity-50 mb-1">
                        {m.role}
                        {m.pending ? " · generating..." : ""}
                      </div>
                      <div>{renderContent(m.content || (m.pending ? "…" : ""))}</div>
                      {m.meta && (
                        <div className="mt-2 pt-2 border-t border-line flex flex-wrap gap-x-3 gap-y-1 text-[9px] opacity-60 font-mono">
                          {m.meta.latencyMs !== undefined && (
                            <span>{m.meta.latencyMs} ms</span>
                          )}
                          {m.meta.ttftMs !== undefined && (
                            <span>ttft {m.meta.ttftMs} ms</span>
                          )}
                          {(m.meta.promptTokens !== undefined ||
                            m.meta.completionTokens !== undefined) && (
                            <span>
                              {m.meta.promptTokens ?? "?"}p /{" "}
                              {m.meta.completionTokens ?? "?"}c
                            </span>
                          )}
                          {m.meta.tps !== undefined && (
                            <span>{m.meta.tps.toFixed(1)} tok/s</span>
                          )}
                          {m.meta.cost !== undefined && (
                            <span>{formatCost(m.meta.cost)}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-3 border-t border-line flex items-end gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                rows={2}
                placeholder="Type a message... (Enter to send, Shift+Enter for newline)"
                className="flex-1 px-3 py-2 rounded-md skeuo-inset text-xs text-fg resize-none"
              />
              {busy ? (
                <button
                  onClick={handleStop}
                  className="px-4 py-2 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs font-semibold flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              ) : (
                <button
                  onClick={handleSend}
                  disabled={!canSend}
                  className="px-4 py-2 rounded-md skeuo-btn-primary text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
