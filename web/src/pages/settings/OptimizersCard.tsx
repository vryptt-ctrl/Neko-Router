import { Flame, Gauge, RefreshCw, ShieldCheck, Sparkles, Trash2, Zap } from "lucide-react";
import type React from "react";
import { Button, Card, CardBody, CardHeader, CardTitle, Input } from "../../components/ui";
import type { OptimizationSettings } from "../../lib/api";
import { ToggleSwitch } from "./ToggleSwitch";

interface OptimizersCardProps {
  optimizations: OptimizationSettings;
  optSaving: boolean;
  cacheClearStatus: string | null;
  updateOpt: (patch: Partial<OptimizationSettings>) => Promise<void> | void;
  handleClearCache: () => Promise<void> | void;
}

const Group: React.FC<{
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, icon, children }) => (
  <section className="space-y-1">
    <h4 className="flex items-center gap-1.5 text-micro font-medium uppercase tracking-wider text-fg-subtle">
      {icon}
      {title}
    </h4>
    <div className="divide-y divide-line-subtle border-t border-line-subtle">{children}</div>
  </section>
);

const Row: React.FC<{
  title: string;
  description: string;
  checked?: boolean;
  onChange?: () => void;
  children?: React.ReactNode;
}> = ({ title, description, checked, onChange, children }) => (
  <div className="flex min-h-11 flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
    <div className="min-w-0">
      <p className="text-body-sm font-medium text-fg">{title}</p>
      <p className="mt-0.5 text-micro leading-relaxed text-fg-subtle">{description}</p>
      {children ? <div className="mt-2">{children}</div> : null}
    </div>
    {checked !== undefined && onChange ? (
      <ToggleSwitch checked={checked} onChange={onChange} />
    ) : null}
  </div>
);

const TIMEOUT_PRESETS = [0, 30, 60, 120, 300];

export const OptimizersCard: React.FC<OptimizersCardProps> = ({
  optimizations,
  optSaving,
  cacheClearStatus,
  updateOpt,
  handleClearCache,
}) => (
  <Card>
    <CardHeader>
      <div className="flex items-center gap-2">
        <Zap className="h-4 w-4 text-fg-subtle" />
        <div>
          <CardTitle>Global Optimizers</CardTitle>
          <p className="text-micro text-fg-subtle">
            Applied automatically to all inbound OpenAI and Anthropic proxy requests.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 text-micro text-fg-subtle">
        {optSaving && (
          <span className="inline-flex items-center gap-1">
            <RefreshCw className="h-3 w-3 animate-spin" />
            Saving
          </span>
        )}
        {cacheClearStatus && <span className="text-success-fg">{cacheClearStatus}</span>}
      </div>
    </CardHeader>
    <CardBody className="space-y-6">
      <Group title="Cache" icon={<Sparkles className="h-3 w-3" />}>
        <Row
          title="Response Cache Engine"
          description="Caches exact prompt completions in SQLite. Identical requests bypass upstream providers with instant 0ms TTFT."
          checked={optimizations.cacheEnabled}
          onChange={() => updateOpt({ cacheEnabled: !optimizations.cacheEnabled })}
        />
        {optimizations.cacheEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="flex items-center gap-2 text-micro text-fg-subtle">
              <span>TTL</span>
              <Input
                type="number"
                min={60}
                step={60}
                value={optimizations.cacheTtlSeconds}
                onChange={(e) =>
                  updateOpt({ cacheTtlSeconds: parseInt(e.target.value, 10) || 3600 })
                }
                className="h-7 w-20 font-mono tabular-nums"
              />
              <span>sec</span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleClearCache}
              className="text-fg-muted hover:text-danger-fg"
            >
              <Trash2 className="h-3 w-3" />
              Purge Cache
            </Button>
          </div>
        )}
      </Group>

      <Group title="Prompt" icon={<Flame className="h-3 w-3" />}>
        <Row
          title="RTK Compression"
          description="Repeated Token Knowledge pruning: strips duplicate lines, redundant sentences and repetitive chat history before forwarding upstream."
          checked={optimizations.rtkCompression}
          onChange={() => updateOpt({ rtkCompression: !optimizations.rtkCompression })}
        />
        <Row
          title="Caveman Mode"
          description="Injects dense brevity instructions: omit pleasantries, greetings, apologies and conversational fluff to slash output tokens."
          checked={optimizations.cavemanMode}
          onChange={() => updateOpt({ cavemanMode: !optimizations.cavemanMode })}
        />
        <Row
          title="Prompt Minifier"
          description="Trims trailing whitespace and collapses consecutive line breaks before hitting the model tokenizers."
          checked={optimizations.minifyPrompt}
          onChange={() => updateOpt({ minifyPrompt: !optimizations.minifyPrompt })}
        />
      </Group>

      <Group title="Network" icon={<ShieldCheck className="h-3 w-3" />}>
        <Row
          title="HTTPS-Only API Enforcement"
          description="Rejects unencrypted HTTP requests to AI proxy endpoints (/v1/chat/completions, /v1/messages, /v1/models) via protocol and X-Forwarded-Proto checks."
          checked={optimizations.httpsOnly}
          onChange={() => updateOpt({ httpsOnly: !optimizations.httpsOnly })}
        />
        <Row
          title="Request Timeout"
          description="Maximum duration allowed for AI proxy requests before timing out with HTTP 504. 0 means unlimited."
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-24">
              <Input
                type="number"
                min={0}
                step={1}
                value={optimizations.requestTimeoutSeconds ?? 0}
                onChange={(e) => {
                  const val = Math.max(0, parseInt(e.target.value || "0", 10));
                  updateOpt({ requestTimeoutSeconds: val });
                }}
                className="h-7 w-full pr-6 font-mono tabular-nums"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-micro text-fg-subtle">
                s
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {TIMEOUT_PRESETS.map((preset) => {
                const selected = (optimizations.requestTimeoutSeconds ?? 0) === preset;
                return (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-pressed={selected}
                    onClick={() => updateOpt({ requestTimeoutSeconds: preset })}
                    className={
                      selected
                        ? "border-line-strong bg-surface-3 text-fg"
                        : "text-fg-muted hover:text-fg"
                    }
                  >
                    {preset === 0 ? "Unlimited" : `${preset}s`}
                  </Button>
                );
              })}
            </div>
          </div>
        </Row>
      </Group>

      <Group title="Catalog" icon={<Gauge className="h-3 w-3" />}>
        <Row
          title="Provider Model Prefix"
          description="When enabled, /v1/models shows each provider's prefix (e.g. bb/glm-flash). When disabled, duplicate models collapse into a single unified entry."
          checked={optimizations.modelPrefixEnabled}
          onChange={() => updateOpt({ modelPrefixEnabled: !optimizations.modelPrefixEnabled })}
        />
      </Group>
    </CardBody>
  </Card>
);
