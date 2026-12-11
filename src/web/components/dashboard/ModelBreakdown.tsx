import { Layers } from "lucide-react";
import { memo } from "react";
import { calculateTokenCost, formatCost, type TelemetryStats } from "../../lib/api";
import { Badge, Card, CardTitle } from "../ui";
import type { TimeFilter } from "./utils";

interface ModelBreakdownProps {
  stats: TelemetryStats | null;
  timeFilter: TimeFilter;
}

export const ModelBreakdown = memo(function ModelBreakdown({
  stats,
  timeFilter,
}: ModelBreakdownProps) {
  if (!stats?.modelStats || stats.modelStats.length === 0) return null;

  return (
    <Card className="p-5">
      <CardTitle className="text-sm mb-3 flex items-center space-x-2">
        <Layers className="w-4 h-4 text-fg-muted" />
        <span>Active Model Distribution ({timeFilter === "All" ? "All Time" : timeFilter})</span>
      </CardTitle>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {stats.modelStats.map((m) => (
          <Card
            key={`${m.provider}-${m.model}`}
            className="p-3.5 rounded-md bg-surface-2 border-line-subtle"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-fg truncate">{m.model}</span>
              <Badge tone="neutral" className="uppercase">
                {m.provider}
              </Badge>
            </div>
            <div className="flex items-center justify-between mt-2.5 text-xs text-fg-subtle">
              <span>{m.requests} requests</span>
              <div className="text-right font-mono">
                <span className="font-medium text-fg">{m.tokens.toLocaleString()} tok</span>
                {(() => {
                  const cost =
                    m.estimatedCost !== undefined && m.estimatedCost > 0
                      ? m.estimatedCost
                      : calculateTokenCost(
                          m.model,
                          m.promptTokens ?? Math.round((m.tokens || 0) * 0.7),
                          m.completionTokens ?? Math.round((m.tokens || 0) * 0.3),
                          m.cachedTokens || 0,
                        );
                  return cost > 0 ? (
                    <span className="text-[11px] text-success-fg ml-1.5 font-semibold">
                      ({formatCost(cost)})
                    </span>
                  ) : null;
                })()}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </Card>
  );
});
