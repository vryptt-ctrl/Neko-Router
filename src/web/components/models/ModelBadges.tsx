import { Brain, Eye, Layers, Wrench } from "lucide-react";
import type React from "react";
import type { RouterModelItem } from "../../lib/api";
import { Badge, type BadgeTone } from "../ui";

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

export function CapabilityBadges({ model }: { model: RouterModelItem }) {
  const caps = model.capabilities || {};
  const badges: { label: string; icon: React.ReactNode; tone: BadgeTone }[] = [];

  if (caps.vision) {
    badges.push({
      label: "vision",
      icon: <Eye className="w-3 h-3" />,
      tone: "info",
    });
  }
  if (caps.reasoning) {
    badges.push({
      label: "reasoning",
      icon: <Brain className="w-3 h-3" />,
      tone: "brand",
    });
  }
  if (caps.tools || caps.function_calling) {
    badges.push({
      label: "tools",
      icon: <Wrench className="w-3 h-3" />,
      tone: "brand",
    });
  }
  if (caps.embeddings) {
    badges.push({
      label: "embeddings",
      icon: <Layers className="w-3 h-3" />,
      tone: "success",
    });
  }

  if (badges.length === 0) {
    return <span className="text-[11px] text-fg-muted">{model.type || "chat"}</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {badges.map((badge) => (
        <Badge key={badge.label} tone={badge.tone}>
          {badge.icon}
          <span>{badge.label}</span>
        </Badge>
      ))}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={STATUS_TONES[status] || "neutral"} className="capitalize">
      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status] || STATUS_DOT.idle}`} />
      <span>{status}</span>
    </Badge>
  );
}
