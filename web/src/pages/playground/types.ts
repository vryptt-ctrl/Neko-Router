export type Protocol = "openai" | "anthropic";

export interface ChatMeta {
  latencyMs?: number;
  ttftMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  tps?: number;
  cost?: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  meta?: ChatMeta;
}
