import { Cpu, SlidersHorizontal } from "lucide-react";
import type React from "react";
import {
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Textarea,
  Toggle,
} from "../../components/ui";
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
  <Card className="flex flex-col">
    <CardHeader>
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="h-4 w-4 text-fg-subtle" />
        <CardTitle>Configuration</CardTitle>
      </div>
      <span className="font-mono text-micro uppercase tracking-wider text-fg-subtle">
        {protocol === "openai" ? "OpenAI" : "Anthropic"}
      </span>
    </CardHeader>
    <CardBody className="space-y-4">
      <Field label="Protocol">
        <div className="grid grid-cols-2 gap-1 rounded-control border border-line bg-surface-2 p-0.5">
          <button
            type="button"
            onClick={() => onProtocolChange("openai")}
            aria-pressed={protocol === "openai"}
            className={`h-7 rounded-control text-micro font-medium transition-colors ${
              protocol === "openai" ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg"
            }`}
          >
            OpenAI Chat
          </button>
          <button
            type="button"
            onClick={() => onProtocolChange("anthropic")}
            aria-pressed={protocol === "anthropic"}
            className={`h-7 rounded-control text-micro font-medium transition-colors ${
              protocol === "anthropic" ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg"
            }`}
          >
            Anthropic
          </button>
        </div>
      </Field>

      <Field label="Client key" htmlFor="playground-client-key">
        <Select
          id="playground-client-key"
          value={keyId}
          onChange={(e) => onKeyChange(e.target.value)}
        >
          {keys.map((k) => (
            <option key={k.id} value={k.id} disabled={!k.isActive}>
              {k.name} {k.isActive ? "" : "(inactive)"}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="System prompt" htmlFor="playground-system-prompt">
        <Textarea
          id="playground-system-prompt"
          value={system}
          onChange={(e) => onSystemChange(e.target.value)}
          rows={3}
          placeholder="You are a helpful assistant..."
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Temperature" htmlFor="playground-temperature" hint="0 – 2">
          <Input
            id="playground-temperature"
            type="number"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(e) =>
              onTemperatureChange(Math.min(2, Math.max(0, Number(e.target.value) || 0)))
            }
            className="font-mono tabular-nums"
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
            className="font-mono tabular-nums"
          />
        </Field>
      </div>

      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line-subtle pt-3">
        <div className="min-w-0">
          <p className="text-body-sm font-medium text-fg">Stream response</p>
          <p className="text-micro text-fg-subtle">Render tokens as they arrive.</p>
        </div>
        <Toggle checked={stream} onChange={onStreamChange} label="Stream response" />
      </div>

      {selectedModel && (
        <div className="space-y-1.5 border-t border-line-subtle pt-3">
          <div className="flex min-w-0 items-center gap-1.5 text-micro text-fg-subtle">
            <Cpu className="h-3 w-3 shrink-0" />
            <span className="truncate font-mono text-fg-muted">{selectedModel.id}</span>
          </div>
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-micro text-fg-subtle">
            <span>{selectedModel.provider}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedModel.status}</span>
            {selectedModel.capabilities?.tools && (
              <>
                <span aria-hidden="true">·</span>
                <span>tools</span>
              </>
            )}
            {selectedModel.capabilities?.vision && (
              <>
                <span aria-hidden="true">·</span>
                <span>vision</span>
              </>
            )}
            {selectedKey?.tokenLimit ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  quota {selectedKey.usedTokens.toLocaleString()}/
                  {selectedKey.tokenLimit.toLocaleString()}
                </span>
              </>
            ) : null}
          </div>
        </div>
      )}
    </CardBody>
  </Card>
);
