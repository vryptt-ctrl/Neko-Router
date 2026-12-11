import { Sparkles } from "lucide-react";
import { memo } from "react";
import { formatCost, type TelemetryStats } from "../../lib/api";
import { Badge, Card } from "../ui";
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

  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
      {/* TOTAL REQUESTS */}
      <Card className="p-3.5">
        <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider flex items-center justify-between">
          <span>Total Requests</span>
          <Badge tone="neutral" className="text-[9px] font-normal">
            {periodLabel}
          </Badge>
        </div>
        <div className="text-2xl font-bold text-fg mt-1">
          {stats ? stats.totalRequests.toLocaleString() : "0"}
        </div>
        <div className="mt-1 text-[11px] text-success-fg flex items-center space-x-1">
          <span className="w-1.5 h-1.5 rounded-full bg-success-solid inline-block" />
          <span>{stats ? `${stats.successRequests} successful` : "0 successful"}</span>
        </div>
      </Card>

      {/* TOTAL INPUT TOKENS */}
      <Card className="p-3.5">
        <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider">
          Total Input Tokens
        </div>
        <div className="text-2xl font-bold text-fg mt-1">
          {stats ? stats.totalPromptTokens.toLocaleString() : "0"}
        </div>
        <div className="mt-1 text-[11px] text-fg-subtle">Inbound prompt context</div>
      </Card>

      {/* CACHED TOKENS */}
      <Card className="p-3.5 border-success-border bg-success-bg">
        <div className="text-[11px] font-semibold text-success-fg uppercase tracking-wider flex items-center space-x-1">
          <span>Cached Tokens</span>
          <Sparkles className="w-3 h-3 text-success-fg" />
        </div>
        <div className="text-2xl font-bold text-success-fg mt-1">
          {stats ? (stats.totalCachedTokens || 0).toLocaleString() : "0"}
        </div>
        <div className="mt-1 text-[11px] text-success-fg">Zero-latency cache hit</div>
      </Card>

      {/* OUTPUT TOKENS */}
      <Card className="p-3.5">
        <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider">
          Output Tokens
        </div>
        <div className="text-2xl font-bold text-fg mt-1">
          {stats ? stats.totalCompletionTokens.toLocaleString() : "0"}
        </div>
        <div className="mt-1 text-[11px] text-fg-subtle">Generated response</div>
      </Card>

      {/* EST. COST */}
      <Card className="p-3.5">
        <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider flex items-center justify-between">
          <span>Est. Cost</span>
          <Badge tone="neutral" className="text-[9px] font-normal">
            {periodLabel}
          </Badge>
        </div>
        <div className="text-2xl font-bold text-fg mt-1">{formatCost(totalCost)}</div>
        <div className="mt-1 text-[11px] text-fg-subtle">Estimated, not actual billing</div>
      </Card>
    </div>
  );
});
