import { Brain, Eye, Layers, Wrench } from "lucide-react";
import type React from "react";
import type { RouterModelItem } from "../../lib/api";

export const STATUS_STYLES: Record<string, string> = {
  operational: "bg-success-bg text-success-fg border-success-border",
  degraded: "bg-warning-bg text-warning-fg border-warning-border",
  offline: "bg-danger-bg text-danger-fg border-danger-border",
  idle: "bg-surface-4 text-fg-subtle border-line-strong",
};

export const STATUS_DOT: Record<string, string> = {
  operational: "bg-success-solid",
  degraded: "bg-warning-solid",
  offline: "bg-danger-solid",
  idle: "bg-surface-4",
};

export function CapabilityBadges({ model }: { model: RouterModelItem }) {
  const caps = model.capabilities || {};
  const badges: { label: string; icon: React.ReactNode; className: string }[] = [];

  if (caps.vision) {
    badges.push({
      label: "vision",
      icon: <Eye className="w-3 h-3" />,
      className: "bg-info-bg text-info-fg border-info-border",
    });
  }
  if (caps.reasoning) {
    badges.push({
      label: "reasoning",
      icon: <Brain className="w-3 h-3" />,
      className: "bg-brand-subtle text-brand-300 border-brand-500",
    });
  }
  if (caps.tools || caps.function_calling) {
    badges.push({
      label: "tools",
      icon: <Wrench className="w-3 h-3" />,
      className: "bg-brand-subtle text-brand-300 border-brand-500",
    });
  }
  if (caps.embeddings) {
    badges.push({
      label: "embeddings",
      icon: <Layers className="w-3 h-3" />,
      className: "bg-success-bg text-success-fg border-success-border",
    });
  }

  if (badges.length === 0) {
    return <span className="text-[11px] text-fg-muted">{model.type || "chat"}</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {badges.map((badge) => (
        <span
          key={badge.label}
          className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${badge.className}`}
        >
          {badge.icon}
          <span>{badge.label}</span>
        </span>
      ))}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold capitalize ${STATUS_STYLES[status] || STATUS_STYLES.idle}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status] || STATUS_DOT.idle}`} />
      <span>{status}</span>
    </span>
  );
}
