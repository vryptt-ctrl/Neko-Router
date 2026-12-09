import { Cpu } from "lucide-react";
import type React from "react";
import type { PlaygroundKeyInfo, RouterModelItem } from "../../lib/api";
import { Button, Card, Field, Input, Select, Textarea, Toggle } from "../ui";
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
  <Card className="p-4 space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex rounded-md overflow-hidden border border-line">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onProtocolChange("openai")}
          className={`rounded-none ${protocol === "openai" ? "bg-surface-3 text-fg" : "text-fg-muted"}`}
        >
          OpenAI Chat
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onProtocolChange("anthropic")}
          className={`rounded-none ${protocol === "anthropic" ? "bg-surface-3 text-fg" : "text-fg-muted"}`}
        >
          Anthropic Messages
        </Button>
      </div>

      <Select
        value={keyId}
        onChange={(e) => onKeyChange(e.target.value)}
        className="w-auto max-w-[220px]"
      >
        {keys.map((k) => (
          <option key={k.id} value={k.id} disabled={!k.isActive}>
            {k.name} {k.isActive ? "" : "(inactive)"}
          </option>
        ))}
      </Select>

      <Select
        value={modelId}
        onChange={(e) => onModelChange(e.target.value)}
        className="max-w-[320px] flex-1 min-w-[200px]"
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
      </Select>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      <Field label="System prompt" htmlFor="playground-system-prompt" className="lg:col-span-2">
        <Textarea
          id="playground-system-prompt"
          value={system}
          onChange={(e) => onSystemChange(e.target.value)}
          rows={2}
          placeholder="You are a helpful assistant..."
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Temperature (${temperature})`} htmlFor="playground-temperature">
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
        </Field>
        <Field label="Max tokens" htmlFor="playground-max-tokens">
          <Input
            id="playground-max-tokens"
            type="number"
            min={1}
            max={200000}
            value={maxTokens}
            onChange={(e) => onMaxTokensChange(Math.max(1, Number(e.target.value) || 1))}
          />
        </Field>
        <div className="col-span-2 flex items-center gap-2 text-[11px] text-fg-subtle">
          <Toggle checked={stream} onChange={onStreamChange} label="Stream response" />
          Stream response
        </div>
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
  </Card>
);
