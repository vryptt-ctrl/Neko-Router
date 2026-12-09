import {
  Clock,
  FileCode2,
  Flame,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tags,
  Trash2,
  Zap,
} from "lucide-react";
import type React from "react";
import type { OptimizationSettings } from "../../lib/api";
import { ToggleSwitch } from "./ToggleSwitch";

interface OptimizersCardProps {
  optimizations: OptimizationSettings;
  optSaving: boolean;
  cacheClearStatus: string | null;
  updateOpt: (patch: Partial<OptimizationSettings>) => Promise<void> | void;
  handleClearCache: () => Promise<void> | void;
}

export const OptimizersCard: React.FC<OptimizersCardProps> = ({
  optimizations,
  optSaving,
  cacheClearStatus,
  updateOpt,
  handleClearCache,
}) => (
  <div className="skeuo-card p-6 space-y-6">
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-line">
      <div className="flex items-center space-x-2.5">
        <div className="p-2 rounded-md bg-warning-bg text-warning-fg">
          <Zap className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
            <span>Global Prompt & Token Optimizers</span>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-success-bg text-success-fg border border-success-border">
              Global Active
            </span>
          </h3>
          <p className="text-xs text-fg-subtle">
            Applied automatically to all inbound OpenAI and Anthropic proxy requests.
          </p>
        </div>
      </div>
      <div className="flex items-center space-x-2">
        {optSaving && (
          <span className="inline-flex items-center text-[11px] text-fg-subtle space-x-1">
            <RefreshCw className="w-3 h-3 animate-spin" />
            <span>Saving...</span>
          </span>
        )}
        {cacheClearStatus && (
          <span className="text-[11px] text-success-fg font-medium animate-pulse">
            {cacheClearStatus}
          </span>
        )}
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* 1. Exact Response Cache Engine */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Sparkles className="w-4 h-4 text-success-fg" />
            <span className="text-xs font-semibold text-fg">Response Cache Engine</span>
          </div>
          <ToggleSwitch
            checked={optimizations.cacheEnabled}
            onChange={() => updateOpt({ cacheEnabled: !optimizations.cacheEnabled })}
          />
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          Caches exact prompt completions in SQLite. Subsequent identical requests bypass upstream
          providers with instant 0ms TTFT.
        </p>
        {optimizations.cacheEnabled && (
          <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center space-x-1.5">
              <span className="text-[11px] text-fg-subtle">TTL:</span>
              <input
                type="number"
                min={60}
                step={60}
                value={optimizations.cacheTtlSeconds}
                onChange={(e) =>
                  updateOpt({ cacheTtlSeconds: parseInt(e.target.value, 10) || 3600 })
                }
                className="w-20 px-2 py-1 rounded-md skeuo-inset text-fg text-[11px] font-mono focus:outline-none"
              />
              <span className="text-[11px] text-fg-subtle">sec</span>
            </div>
            <button
              type="button"
              onClick={handleClearCache}
              className="skeuo-btn inline-flex items-center space-x-1 px-2.5 py-1 text-[11px] font-medium rounded-md text-fg-muted hover:text-danger-fg transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              <span>Purge Cache</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. RTK Compression */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <FileCode2 className="w-4 h-4 text-info-fg" />
            <span className="text-xs font-semibold text-fg">RTK Compression</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-info-bg text-info-fg">
              De-duplicate
            </span>
          </div>
          <ToggleSwitch
            checked={optimizations.rtkCompression}
            onChange={() => updateOpt({ rtkCompression: !optimizations.rtkCompression })}
          />
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          Repeated Token Knowledge pruning: strips identical duplicate lines, redundant sentences,
          and repetitive chat history bloat before forwarding upstream.
        </p>
      </div>

      {/* 3. Caveman Mode */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Flame className="w-4 h-4 text-warning-fg" />
            <span className="text-xs font-semibold text-fg">Caveman Mode</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-warning-bg text-warning-fg">
              Ultra-Dense
            </span>
          </div>
          <ToggleSwitch
            checked={optimizations.cavemanMode}
            onChange={() => updateOpt({ cavemanMode: !optimizations.cavemanMode })}
          />
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          Injects dense brevity instructions. Omit all pleasantries, greetings, apologies, and
          conversational fluff to slash output tokens.
        </p>
      </div>

      {/* 4. Whitespace & Prompt Minifier */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Zap className="w-4 h-4 text-info-fg" />
            <span className="text-xs font-semibold text-fg">Prompt Minifier</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-info-bg text-info-fg">
              Trim Space
            </span>
          </div>
          <ToggleSwitch
            checked={optimizations.minifyPrompt}
            onChange={() => updateOpt({ minifyPrompt: !optimizations.minifyPrompt })}
          />
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          Minifies prompt payloads by trimming trailing whitespace and collapsing consecutive line
          breaks before hitting the model tokenizers.
        </p>
      </div>

      {/* 5. Provider Model Prefix */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3 col-span-1 md:col-span-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Tags className="w-4 h-4 text-brand-400" />
            <span className="text-xs font-semibold text-fg">Provider Model Prefix</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-brand-subtle text-brand-300">
              {optimizations.modelPrefixEnabled ? "Prefix Shown" : "Unified Names"}
            </span>
          </div>
          <ToggleSwitch
            checked={optimizations.modelPrefixEnabled}
            onChange={() => updateOpt({ modelPrefixEnabled: !optimizations.modelPrefixEnabled })}
          />
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          When enabled, the /v1/models list shows each provider's prefix (e.g.{" "}
          <span className="font-mono">bb/glm-flash</span>). When disabled, prefixes are hidden and
          duplicate models from multiple providers collapse into a single unified entry.
        </p>
      </div>

      {/* 6. HTTPS-Only API Enforcement */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3 col-span-1 md:col-span-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-success-fg" />
            <span className="text-xs font-semibold text-fg">HTTPS-Only API Enforcement</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-brand-subtle text-brand-300">
              Strict TLS
            </span>
          </div>
          <ToggleSwitch
            checked={optimizations.httpsOnly}
            onChange={() => updateOpt({ httpsOnly: !optimizations.httpsOnly })}
          />
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          Rejects unencrypted HTTP requests to AI proxy endpoints (/v1/chat/completions,
          /v1/messages, /v1/models). Enforces TLS encryption via protocol check and
          X-Forwarded-Proto inspection.
        </p>
      </div>

      {/* 7. Request Timeout (API Duration Limit) */}
      <div className="skeuo-card-subtle p-4 rounded-md space-y-3 col-span-1 md:col-span-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <Clock className="w-4 h-4 text-warning-fg" />
            <span className="text-xs font-semibold text-fg">
              Request Timeout (API Duration Limit)
            </span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-warning-bg text-warning-fg">
              {(optimizations.requestTimeoutSeconds ?? 0) === 0
                ? "Unlimited (0s)"
                : `${optimizations.requestTimeoutSeconds}s Limit`}
            </span>
          </div>

          {/* Number input and preset buttons */}
          <div className="flex items-center space-x-2">
            <div className="relative w-28">
              <input
                type="number"
                min={0}
                step={1}
                value={optimizations.requestTimeoutSeconds ?? 0}
                onChange={(e) => {
                  const val = Math.max(0, parseInt(e.target.value || "0", 10));
                  updateOpt({ requestTimeoutSeconds: val });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md skeuo-inset text-fg pr-6 focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-fg-subtle font-mono pointer-events-none">
                s
              </span>
            </div>

            <div className="flex items-center space-x-1">
              {[0, 30, 60, 120, 300].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updateOpt({ requestTimeoutSeconds: preset })}
                  className={`px-2 py-1 text-[10px] font-mono font-medium rounded transition-colors ${(optimizations.requestTimeoutSeconds ?? 0) === preset ? "bg-warning-solid text-fg-inverse font-bold" : "skeuo-btn text-fg-muted hover:text-warning-fg"}`}
                >
                  {preset === 0 ? "Unlimited" : `${preset}s`}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="text-[11px] text-fg-subtle leading-relaxed">
          Sets the maximum duration (in seconds) allowed for AI proxy requests before timing out
          with HTTP 504. Default is{" "}
          <code className="font-mono text-warning-fg font-semibold">0</code> (unlimited duration).
        </p>
      </div>
    </div>
  </div>
);
