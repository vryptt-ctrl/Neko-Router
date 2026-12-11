import { Send, Sparkles, Square } from "lucide-react";
import type React from "react";
import { memo, useEffect, useMemo, useRef } from "react";
import type { RouterModelItem } from "../../lib/api";
import { formatCost } from "../../lib/api";
import { Button, Card, EmptyState, Textarea } from "../ui";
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

/** Distance from the bottom (in px) within which the view keeps following new output. */
const STICK_THRESHOLD_PX = 80;

interface MessageBubbleProps {
  message: ChatMessage;
}

const MessageBubble = memo(function MessageBubble({ message: m }: MessageBubbleProps) {
  // Parsing is the expensive part, so only redo it when this bubble's content changes.
  const content = useMemo(
    () => renderContent(m.content || (m.pending ? "…" : "")),
    [m.content, m.pending],
  );

  return (
    <div className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${m.role === "user" ? "bg-surface-3 text-fg" : "skeuo-inset text-fg"}`}
      >
        <div className="text-[9px] uppercase tracking-wider opacity-50 mb-1">
          {m.role}
          {m.pending ? " · generating..." : ""}
        </div>
        <div>{content}</div>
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
  );
});

interface ChatPanelProps {
  messages: ChatMessage[];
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
  selectedModel,
  input,
  onInputChange,
  onSend,
  onStop,
  busy,
  canSend,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  // Whether the view should follow new output; updated from real scroll events.
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      stickToBottomRef.current =
        el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_THRESHOLD_PX;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // Throttle auto-scroll to one write per frame and only when the user is near
  // the bottom, so scrolling up is never fought by incoming stream chunks.
  // biome-ignore lint/correctness/useExhaustiveDependencies: messages is the intended trigger for auto-scrolling the chat; the effect only reads scrollRef.
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const frame = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);

  return (
    <Card className="flex flex-col h-[52vh] min-h-[320px]">
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
          <EmptyState
            className="h-full"
            icon={<Sparkles className="w-7 h-7" />}
            title={`Send a message to start testing ${selectedModel?.id || "a model"}.`}
          />
        ) : (
          messages.map((m) => <MessageBubble key={m.id} message={m} />)
        )}
      </div>

      <div className="p-3 border-t border-line flex items-end gap-2">
        <Textarea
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
          className="flex-1 resize-none"
        />
        {busy ? (
          <Button
            type="button"
            variant="secondary"
            onClick={onStop}
            className="bg-danger-bg border-danger-border text-danger-fg hover:bg-danger-bg"
          >
            <Square className="w-3.5 h-3.5" />
            Stop
          </Button>
        ) : (
          <Button type="button" variant="primary" onClick={onSend} disabled={!canSend}>
            <Send className="w-3.5 h-3.5" />
            Send
          </Button>
        )}
      </div>
    </Card>
  );
};
