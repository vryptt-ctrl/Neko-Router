import { Check, Copy, Send, Sparkles, Square } from "lucide-react";
import type React from "react";
import { memo, useEffect, useMemo, useRef } from "react";
import { Button, Card, EmptyState, Textarea } from "../../components/ui";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import type { RouterModelItem } from "../../lib/api";
import { formatCost } from "../../lib/api";
import type { ChatMessage } from "./types";

const CodeBlock: React.FC<{ code: string }> = ({ code }) => {
  const { copied, copy } = useCopyToClipboard<boolean>();

  return (
    <div className="my-2 overflow-hidden rounded-control border border-line-subtle bg-canvas">
      <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-2.5 py-1">
        <span className="font-mono text-micro uppercase tracking-wider text-fg-subtle">code</span>
        <button
          type="button"
          onClick={() => copy(code, true)}
          aria-label="Copy code"
          className="inline-flex h-6 items-center gap-1 rounded-control px-1.5 text-micro font-medium text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg"
        >
          {copied ? <Check className="h-3 w-3 text-success-fg" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-80 overflow-auto p-2.5 font-mono text-meta leading-relaxed text-fg whitespace-pre">
        {code}
      </pre>
    </div>
  );
};

function renderContent(content: string): React.ReactNode {
  const parts = content.split("```");
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: alternating text/code segments, never reordered
      <CodeBlock key={index} code={part.replace(/^\w+\n/, "")} />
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
  const isUser = m.role === "user";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`min-w-0 max-w-[85%] rounded-control border px-3 py-2 ${
          isUser ? "border-line bg-surface-2" : "border-line-subtle bg-surface-1"
        }`}
      >
        <div className="mb-1 flex items-center gap-2 text-micro font-medium uppercase tracking-wider text-fg-subtle">
          <span>{m.role}</span>
          {m.pending && <span className="text-fg-disabled">generating…</span>}
        </div>
        <div className="text-body-sm leading-relaxed text-fg">{content}</div>
        {m.meta && (
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line-subtle pt-2 font-mono text-micro tabular-nums text-fg-subtle">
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
    <Card className="flex h-[70vh] min-h-[420px] flex-col lg:h-[calc(100vh-13rem)]">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <span className="min-w-0 truncate font-mono text-micro text-fg-muted">
          {selectedModel?.id || "no model selected"}
        </span>
        <span className="shrink-0 font-mono text-micro tabular-nums text-fg-subtle">
          {messages.length} msg
        </span>
      </div>

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <EmptyState
            className="h-full"
            icon={<Sparkles className="h-6 w-6" />}
            title={`Send a message to start testing ${selectedModel?.id || "a model"}.`}
          />
        ) : (
          messages.map((m) => <MessageBubble key={m.id} message={m} />)
        )}
      </div>

      <div className="sticky bottom-0 border-t border-line bg-surface-1 p-3">
        <div className="flex items-end gap-2">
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
              className="shrink-0 border-danger-border text-danger-fg hover:bg-danger-bg"
            >
              <Square className="h-3.5 w-3.5" />
              Stop
            </Button>
          ) : (
            <Button type="button" variant="primary" onClick={onSend} disabled={!canSend}>
              <Send className="h-3.5 w-3.5" />
              Send
            </Button>
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-micro tabular-nums text-fg-subtle">
          <span>{input.length} chars</span>
          <span>Enter send · Shift+Enter newline</span>
        </div>
      </div>
    </Card>
  );
};
