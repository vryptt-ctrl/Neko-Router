import { Check, Copy, Globe } from "lucide-react";
import type React from "react";
import { Button, Card } from "../../components/ui";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";

interface BaseUrlBarProps {
  openAiBaseUrl: string;
  anthropicBaseUrl: string;
}

export const BaseUrlBar: React.FC<BaseUrlBarProps> = ({ openAiBaseUrl, anthropicBaseUrl }) => {
  const { copied: copiedType, copy: copyBaseUrl } = useCopyToClipboard<"v1" | "root">();

  return (
    <Card className="flex flex-col justify-between gap-4 p-4 md:flex-row md:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-line bg-surface-2 text-fg-muted">
          <Globe aria-hidden="true" className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-body-sm font-semibold text-fg">Router base URL</span>
            <span className="flex items-center gap-1.5 text-micro text-fg-subtle">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success-solid" />
              Active
            </span>
          </div>
          <div
            className="mt-0.5 max-w-md truncate font-mono text-micro text-fg-subtle sm:max-w-xl"
            title={openAiBaseUrl}
          >
            {openAiBaseUrl}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => copyBaseUrl(openAiBaseUrl, "v1")}
          title="Copy OpenAI compatible base URL"
        >
          {copiedType === "v1" ? (
            <>
              <Check aria-hidden="true" className="h-3.5 w-3.5 text-success-fg" />
              <span className="text-success-fg">Copied OpenAI URL</span>
            </>
          ) : (
            <>
              <Copy aria-hidden="true" className="h-3.5 w-3.5 text-fg-subtle" />
              <span>
                Copy base URL (<code className="font-mono text-micro text-fg-muted">/v1</code>)
              </span>
            </>
          )}
        </Button>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => copyBaseUrl(anthropicBaseUrl, "root")}
          title="Copy Anthropic base URL"
        >
          {copiedType === "root" ? (
            <>
              <Check aria-hidden="true" className="h-3.5 w-3.5 text-success-fg" />
              <span className="text-success-fg">Copied Anthropic URL</span>
            </>
          ) : (
            <>
              <Copy aria-hidden="true" className="h-3.5 w-3.5 text-fg-subtle" />
              <span>Copy root URL (Anthropic)</span>
            </>
          )}
        </Button>
      </div>
    </Card>
  );
};
