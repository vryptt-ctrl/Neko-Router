export type TimeFilter = "Today" | "24h" | "7D" | "30D" | "All";

export function formatTimeAgo(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function getProviderTag(name: string): string {
  const clean = name.trim().toUpperCase();
  if (clean.includes("OPENAI")) return "OA";
  if (clean.includes("ANTHROPIC") || clean.includes("CLAUDE")) return "AN";
  if (clean.includes("DEEPSEEK")) return "DS";
  if (clean.includes("GROQ")) return "GQ";
  if (clean.includes("RYZUMI")) return "OP";
  if (clean.includes("OPENCODE")) return "OC";
  if (clean.includes("MIMO")) return "MM";
  if (clean.includes("GEMINI")) return "GM";
  if (clean.includes("OLLAMA")) return "OL";
  const parts = clean.split(/[\s-_]+/);
  if (parts.length >= 2) {
    return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
  }
  return clean.slice(0, 2);
}
