import { Brain, Eye, Layers, Wrench } from "lucide-react";
import type React from "react";
import type { BadgeTone } from "../../components/ui";
import type { RouterModelItem } from "../../lib/api";

export const STATUS_TONES: Record<string, BadgeTone> = {
  operational: "success",
  degraded: "warning",
  offline: "danger",
  idle: "neutral",
};

export const STATUS_DOT: Record<string, string> = {
  operational: "bg-success-solid",
  degraded: "bg-warning-solid",
  offline: "bg-danger-solid",
  idle: "bg-surface-4",
};

const CAPABILITY_CHIP =
  "inline-flex items-center gap-1 rounded border border-line-subtle bg-surface-2 px-1.5 py-0.5 text-micro leading-none text-fg-muted";

export function CapabilityBadges({ model }: { model: RouterModelItem }) {
  const caps = model.capabilities || {};
  const badges: { label: string; icon: React.ReactNode }[] = [];

  if (caps.vision) {
    badges.push({ label: "vision", icon: <Eye className="h-3 w-3" /> });
  }
  if (caps.reasoning) {
    badges.push({ label: "reasoning", icon: <Brain className="h-3 w-3" /> });
  }
  if (caps.tools || caps.function_calling) {
    badges.push({ label: "tools", icon: <Wrench className="h-3 w-3" /> });
  }
  if (caps.embeddings) {
    badges.push({ label: "embeddings", icon: <Layers className="h-3 w-3" /> });
  }

  if (badges.length === 0) {
    return <span className="text-micro text-fg-subtle">{model.type || "chat"}</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {badges.map((badge) => (
        <span key={badge.label} className={CAPABILITY_CHIP}>
          <span className="text-fg-subtle">{badge.icon}</span>
          <span>{badge.label}</span>
        </span>
      ))}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-meta capitalize text-fg-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[status] || STATUS_DOT.idle}`} />
      <span>{status}</span>
    </span>
  );
}
