import { memo } from "react";
import { Card, Stat } from "../../components/ui";
import { formatCost, type TelemetryStats } from "../../lib/api";
import type { TimeFilter } from "./utils";

interface MetricsCardsProps {
  stats: TelemetryStats | null;
  timeFilter: TimeFilter;
  totalCost: number;
}

export const MetricsCards = memo(function MetricsCards({
  stats,
  timeFilter,
  totalCost,
}: MetricsCardsProps) {
  const periodLabel = timeFilter === "All" ? "all time" : timeFilter.toLowerCase();
  const cachedTokens = stats ? stats.totalCachedTokens || 0 : 0;
  const cachedShare =
    stats && stats.totalPromptTokens > 0
      ? Math.min(100, Math.round((cachedTokens / stats.totalPromptTokens) * 100))
      : 0;
  const successRequests = stats ? stats.successRequests : 0;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <Card className="p-4">
        <Stat
          label="Total requests"
          value={
            <span className="font-mono">{stats ? stats.totalRequests.toLocaleString() : "0"}</span>
          }
          hint={
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${successRequests > 0 ? "bg-success-solid" : "bg-surface-4"}`}
              />
              <span className="font-mono tabular-nums">{successRequests.toLocaleString()}</span>
              <span>successful</span>
            </span>
          }
        />
      </Card>

      <Card className="p-4">
        <Stat
          label="Input tokens"
          value={
            <span className="font-mono">
              {stats ? stats.totalPromptTokens.toLocaleString() : "0"}
            </span>
          }
          hint="Prompt context"
        />
      </Card>

      <Card className="p-4">
        <Stat
          label="Cached tokens"
          value={<span className="font-mono">{cachedTokens.toLocaleString()}</span>}
          hint={
            cachedShare > 0 ? (
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-success-solid"
                />
                <span className="font-mono tabular-nums">{cachedShare}%</span>
                <span>of input cached</span>
              </span>
            ) : (
              "No cache hits yet"
            )
          }
        />
      </Card>

      <Card className="p-4">
        <Stat
          label="Output tokens"
          value={
            <span className="font-mono">
              {stats ? stats.totalCompletionTokens.toLocaleString() : "0"}
            </span>
          }
          hint="Generated response"
        />
      </Card>

      <Card className="p-4">
        <Stat
          label="Est. cost"
          value={<span className="font-mono">{formatCost(totalCost)}</span>}
          hint={`Estimated · ${periodLabel}`}
        />
      </Card>
    </div>
  );
});
