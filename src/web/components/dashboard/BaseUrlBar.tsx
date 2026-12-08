import { Check, Copy, Globe } from "lucide-react";
import type React from "react";
import { useState } from "react";

interface BaseUrlBarProps {
  openAiBaseUrl: string;
  anthropicBaseUrl: string;
}

export const BaseUrlBar: React.FC<BaseUrlBarProps> = ({ openAiBaseUrl, anthropicBaseUrl }) => {
  const [copiedType, setCopiedType] = useState<"v1" | "root" | null>(null);

  const copyBaseUrl = (url: string, type: "v1" | "root") => {
    navigator.clipboard.writeText(url);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2000);
  };

  return (
    <div className="skeuo-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-line bg-gradient-to-r from-surface-2 via-surface-2 to-surface-2">
      <div className="flex items-center space-x-3.5">
        <div className="w-9 h-9 rounded-lg bg-warning-bg border border-warning-border flex items-center justify-center text-warning-fg shadow-sm">
          <Globe className="w-4 h-4" />
        </div>
        <div>
          <div className="flex items-center space-x-2">
            <span className="text-xs font-semibold text-fg">Router Base URL</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-medium bg-success-bg text-success-fg border border-success-border">
              ACTIVE
            </span>
          </div>
          <div className="text-xs font-mono text-fg-subtle mt-0.5 truncate max-w-md sm:max-w-xl">
            {openAiBaseUrl}
          </div>
        </div>
      </div>

      {/* Copy Buttons for OpenAI and Anthropic */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => copyBaseUrl(openAiBaseUrl, "v1")}
          className="skeuo-btn px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 text-fg cursor-pointer shadow-sm hover:border-warning-border"
          title="Copy OpenAI Compatible Base URL"
        >
          {copiedType === "v1" ? (
            <>
              <Check className="w-3.5 h-3.5 text-success-fg" />
              <span className="text-success-fg font-semibold">Copied OpenAI URL!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-fg-subtle" />
              <span>
                Copy Base URL (<code className="font-mono text-[11px] text-warning-fg">/v1</code>)
              </span>
            </>
          )}
        </button>

        <button
          onClick={() => copyBaseUrl(anthropicBaseUrl, "root")}
          className="skeuo-btn px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 text-fg cursor-pointer shadow-sm hover:border-warning-border"
          title="Copy Anthropic Base URL"
        >
          {copiedType === "root" ? (
            <>
              <Check className="w-3.5 h-3.5 text-success-fg" />
              <span className="text-success-fg font-semibold">Copied Anthropic URL!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-fg-subtle" />
              <span>Copy Root URL (Anthropic)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
