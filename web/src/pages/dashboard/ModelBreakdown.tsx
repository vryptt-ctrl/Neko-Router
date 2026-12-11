import { Layers } from "lucide-react";
import { memo } from "react";
import { Card, CardBody, CardHeader, CardTitle, EmptyState } from "../../components/ui";
import { calculateTokenCost, formatCost, type TelemetryStats } from "../../lib/api";
import type { TimeFilter } from "./utils";

interface ModelBreakdownProps {
  stats: TelemetryStats | null;
  timeFilter: TimeFilter;
}

/** Categorical chart palette, in the same order as the design tokens. */
const BAR_COLORS = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
  "bg-chart-6",
  "bg-chart-7",
  "bg-chart-8",
] as const;

/** Same fallback chain the dashboard has always used for per-model cost. */
function modelCost(model: TelemetryStats["modelStats"][number]): number {
  if (model.estimatedCost !== undefined && model.estimatedCost > 0) {
    return model.estimatedCost;
  }
  return calculateTokenCost(
    model.model,
    model.promptTokens ?? Math.round((model.tokens || 0) * 0.7),
    model.completionTokens ?? Math.round((model.tokens || 0) * 0.3),
    model.cachedTokens || 0,
  );
}

export const ModelBreakdown = memo(function ModelBreakdown({
  stats,
  timeFilter,
}: ModelBreakdownProps) {
  const models = stats?.modelStats ?? [];
  const periodLabel = timeFilter === "All" ? "All time" : timeFilter;
  const maxTokens = models.reduce((max, model) => Math.max(max, model.tokens || 0), 0);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers aria-hidden="true" className="h-3.5 w-3.5 text-fg-subtle" />
          Model distribution
        </CardTitle>
        <span className="font-mono text-micro text-fg-subtle">{periodLabel}</span>
      </CardHeader>

      <CardBody className="flex-1">
        {models.length === 0 ? (
          <EmptyState
            className="h-full py-8"
            icon={<Layers className="h-5 w-5" />}
            title="No model traffic yet"
            description="Model usage will appear here once requests are routed."
          />
        ) : (
          <ul className="space-y-3.5">
            {models.map((model, index) => {
              const tokens = model.tokens || 0;
              const width = maxTokens > 0 ? Math.max(2, Math.round((tokens / maxTokens) * 100)) : 0;
              const cost = modelCost(model);
              const color = BAR_COLORS[index % BAR_COLORS.length] ?? BAR_COLORS[0];

              return (
                <li key={`${model.provider}-${model.model}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-mono text-micro text-fg" title={model.model}>
                      {model.model}
                    </span>
                    <span className="shrink-0 font-mono text-micro tabular-nums text-fg-muted">
                      {tokens.toLocaleString()}
                    </span>
                  </div>

                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div
                      className={`h-full rounded-full ${color}`}
                      style={{ width: `${width}%` }}
                    />
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-2 text-micro text-fg-subtle">
                    <span className="truncate">{model.provider}</span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {model.requests.toLocaleString()} req
                      {cost > 0 ? (
                        <span className="text-fg-muted"> · {formatCost(cost)}</span>
                      ) : null}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
});
