import { Send, Sparkles, Square } from "lucide-react";
import type React from "react";
import type { RouterModelItem } from "../../lib/api";
import { formatCost } from "../../lib/api";
import type { ChatMessage } from "./types";

function renderContent(content: string): React.ReactNode {
  const parts = content.split("```");
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <pre
        // biome-ignore lint/suspicious/noArrayIndexKey: alternating text/code segments, never reordered
        key={index}
        className="mt-2 mb-2 p-3 rounded-md bg-surface-2 text-fg text-[11px] overflow-x-auto font-mono whitespace-pre"
      >
        {part.replace(/^\w+\n/, "")}
      </pre>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: alternating text/code segments, never reordered
      <span key={index} className="whitespace-pre-wrap break-words">
        {part}
      </span>
    ),
  );
}

interface ChatPanelProps {
  messages: ChatMessage[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
  selectedModel?: RouterModelItem;
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  canSend: boolean;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  scrollRef,
  selectedModel,
  input,
  onInputChange,
  onSend,
  onStop,
  busy,
  canSend,
}) => (
  <div className="skeuo-card flex flex-col h-[52vh] min-h-[320px]">
    <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
      {messages.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-fg-muted">
          <Sparkles className="w-7 h-7" />
          <p className="text-xs">
            Send a message to start testing {selectedModel?.id || "a model"}.
          </p>
        </div>
      ) : (
        messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${m.role === "user" ? "bg-surface-3 text-fg" : "skeuo-inset text-fg"}`}
            >
              <div className="text-[9px] uppercase tracking-wider opacity-50 mb-1">
                {m.role}
                {m.pending ? " · generating..." : ""}
              </div>
              <div>{renderContent(m.content || (m.pending ? "…" : ""))}</div>
              {m.meta && (
                <div className="mt-2 pt-2 border-t border-line flex flex-wrap gap-x-3 gap-y-1 text-[9px] opacity-60 font-mono">
                  {m.meta.latencyMs !== undefined && <span>{m.meta.latencyMs} ms</span>}
                  {m.meta.ttftMs !== undefined && <span>ttft {m.meta.ttftMs} ms</span>}
                  {(m.meta.promptTokens !== undefined || m.meta.completionTokens !== undefined) && (
                    <span>
                      {m.meta.promptTokens ?? "?"}p / {m.meta.completionTokens ?? "?"}c
                    </span>
                  )}
                  {m.meta.tps !== undefined && <span>{m.meta.tps.toFixed(1)} tok/s</span>}
                  {m.meta.cost !== undefined && <span>{formatCost(m.meta.cost)}</span>}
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
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSend();
          }
        }}
        rows={2}
        placeholder="Type a message... (Enter to send, Shift+Enter for newline)"
        className="flex-1 px-3 py-2 rounded-md skeuo-inset text-xs text-fg resize-none"
      />
      {busy ? (
        <button
          type="button"
          onClick={onStop}
          className="px-4 py-2 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs font-semibold flex items-center gap-1.5"
        >
          <Square className="w-3.5 h-3.5" />
          Stop
        </button>
      ) : (
        <button
          type="button"
          onClick={onSend}
          disabled={!canSend}
          className="px-4 py-2 rounded-md skeuo-btn-primary text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      )}
    </div>
  </div>
);
