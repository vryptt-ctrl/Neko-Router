import { Cpu } from "lucide-react";
import type React from "react";
import type { PlaygroundKeyInfo, RouterModelItem } from "../../lib/api";
import type { Protocol } from "./types";

interface ConfigPanelProps {
  protocol: Protocol;
  onProtocolChange: (next: Protocol) => void;
  keys: PlaygroundKeyInfo[];
  keyId: string;
  onKeyChange: (id: string) => void;
  selectedKey?: PlaygroundKeyInfo;
  models: RouterModelItem[];
  modelId: string;
  onModelChange: (id: string) => void;
  loadingModels: boolean;
  selectedModel?: RouterModelItem;
  system: string;
  onSystemChange: (value: string) => void;
  temperature: number;
  onTemperatureChange: (value: number) => void;
  maxTokens: number;
  onMaxTokensChange: (value: number) => void;
  stream: boolean;
  onStreamChange: (value: boolean) => void;
}

export const ConfigPanel: React.FC<ConfigPanelProps> = ({
  protocol,
  onProtocolChange,
  keys,
  keyId,
  onKeyChange,
  selectedKey,
  models,
  modelId,
  onModelChange,
  loadingModels,
  selectedModel,
  system,
  onSystemChange,
  temperature,
  onTemperatureChange,
  maxTokens,
  onMaxTokensChange,
  stream,
  onStreamChange,
}) => (
  <div className="skeuo-card p-4 space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-md overflow-hidden border border-line">
        <button
          type="button"
          onClick={() => onProtocolChange("openai")}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${protocol === "openai" ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-3"}`}
        >
          OpenAI Chat
        </button>
        <button
          type="button"
          onClick={() => onProtocolChange("anthropic")}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${protocol === "anthropic" ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-3"}`}
        >
          Anthropic Messages
        </button>
      </div>

      <select
        value={keyId}
        onChange={(e) => onKeyChange(e.target.value)}
        className="px-3 py-1.5 rounded-md skeuo-inset text-xs text-fg max-w-[220px]"
      >
        {keys.map((k) => (
          <option key={k.id} value={k.id} disabled={!k.isActive}>
            {k.name} {k.isActive ? "" : "(inactive)"}
          </option>
        ))}
      </select>

      <select
        value={modelId}
        onChange={(e) => onModelChange(e.target.value)}
        className="px-3 py-1.5 rounded-md skeuo-inset text-xs text-fg max-w-[320px] flex-1 min-w-[200px]"
      >
        {loadingModels && <option value="">Loading models...</option>}
        {!loadingModels && models.length === 0 && (
          <option value="">No models available for this key</option>
        )}
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.id} · {m.provider} · {m.status}
          </option>
        ))}
      </select>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      <div className="lg:col-span-2">
        <label
          htmlFor="playground-system-prompt"
          className="block text-[11px] font-medium text-fg-subtle mb-1"
        >
          System prompt
        </label>
        <textarea
          id="playground-system-prompt"
          value={system}
          onChange={(e) => onSystemChange(e.target.value)}
          rows={2}
          placeholder="You are a helpful assistant..."
          className="w-full px-3 py-2 rounded-md skeuo-inset text-xs text-fg resize-y"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="playground-temperature"
            className="block text-[11px] font-medium text-fg-subtle mb-1"
          >
            Temperature ({temperature})
          </label>
          <input
            id="playground-temperature"
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(e) => onTemperatureChange(Number(e.target.value))}
            className="w-full"
          />
        </div>
        <div>
          <label
            htmlFor="playground-max-tokens"
            className="block text-[11px] font-medium text-fg-subtle mb-1"
          >
            Max tokens
          </label>
          <input
            id="playground-max-tokens"
            type="number"
            min={1}
            max={200000}
            value={maxTokens}
            onChange={(e) => onMaxTokensChange(Math.max(1, Number(e.target.value) || 1))}
            className="w-full px-3 py-2 rounded-md skeuo-inset text-xs text-fg"
          />
        </div>
        <label className="col-span-2 flex items-center gap-2 text-[11px] text-fg-subtle cursor-pointer">
          <input
            type="checkbox"
            checked={stream}
            onChange={(e) => onStreamChange(e.target.checked)}
          />
          Stream response
        </label>
      </div>
    </div>

    {selectedModel && (
      <div className="flex flex-wrap items-center gap-2 text-[10px] text-fg-subtle">
        <span className="inline-flex items-center gap-1">
          <Cpu className="w-3 h-3" />
          {selectedModel.provider}
        </span>
        <span>·</span>
        <span>{selectedModel.status}</span>
        {selectedModel.capabilities?.tools && (
          <>
            <span>·</span>
            <span>tools</span>
          </>
        )}
        {selectedModel.capabilities?.vision && (
          <>
            <span>·</span>
            <span>vision</span>
          </>
        )}
        {selectedKey?.tokenLimit ? (
          <>
            <span>·</span>
            <span>
              quota {selectedKey.usedTokens.toLocaleString()}/
              {selectedKey.tokenLimit.toLocaleString()}
            </span>
          </>
        ) : null}
      </div>
    )}
  </div>
);
