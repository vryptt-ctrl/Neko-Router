import { Key, Terminal } from "lucide-react";
import type React from "react";
import { Badge, Button, Card } from "../ui";

interface KeysHeaderProps {
  activeSubTab: "secret-keys" | "router-keys";
  setActiveSubTab: (tab: "secret-keys" | "router-keys") => void;
  secretKeysCount: number;
  routerApiKeysCount: number;
}

export const KeysHeader: React.FC<KeysHeaderProps> = ({
  activeSubTab,
  setActiveSubTab,
  secretKeysCount,
  routerApiKeysCount,
}) => (
  <>
    {/* Top Header & Sub-tab Selector */}
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-fg">Endpoint & Keys</h2>
        <p className="text-xs text-fg-subtle">
          Manage Router Integration API Keys and AI Proxy Secret Keys independently with a 1-to-many
          relationship.
        </p>
      </div>

      {/* Sub-tab Pills */}
      <div className="flex items-center space-x-2">
        <div className="flex items-center p-1 rounded-lg bg-surface-3 border border-line text-xs">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActiveSubTab("secret-keys")}
            className={`h-auto gap-2 rounded-md px-3.5 py-1.5 font-semibold transition-all ${
              activeSubTab === "secret-keys"
                ? "bg-surface-2 text-fg shadow-xs hover:bg-surface-2"
                : "text-fg-subtle hover:bg-transparent hover:text-fg"
            }`}
          >
            <Key className="w-3.5 h-3.5" />
            <span>Secret Keys (AI Proxy)</span>
            <Badge tone="brand" className="ml-1 px-1.5 py-0.2 font-bold">
              {secretKeysCount}
            </Badge>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActiveSubTab("router-keys")}
            className={`h-auto gap-2 rounded-md px-3.5 py-1.5 font-semibold transition-all ${
              activeSubTab === "router-keys"
                ? "bg-surface-2 text-fg shadow-xs hover:bg-surface-2"
                : "text-fg-subtle hover:bg-transparent hover:text-fg"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>API Keys (Router Integration)</span>
            <Badge tone="success" className="ml-1 px-1.5 py-0.2 font-bold">
              {routerApiKeysCount}
            </Badge>
          </Button>
        </div>
      </div>
    </div>

    {/* Conceptual Separation Explainer Card */}
    <Card className="p-3.5 rounded-xl bg-surface-2 text-xs text-fg-muted shadow-none">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex items-start space-x-2.5">
          <div className="p-1.5 rounded-md bg-brand-subtle text-brand-300 shrink-0">
            <Key className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-fg">
              Secret Keys (<code className="font-mono text-[11px]">sk-neko-...</code>)
            </span>
            <p className="text-[11px] text-fg-subtle mt-0.5 leading-relaxed">
              Used strictly by AI clients & SDKs (OpenAI, Anthropic, Cursor, Cline) to query{" "}
              <code className="font-mono">/v1/chat/completions</code>,{" "}
              <code className="font-mono">/v1/messages</code>, and{" "}
              <code className="font-mono">/v1/models</code>. Each secret key is strictly owned by
              one API Key.
            </p>
          </div>
        </div>

        <div className="flex items-start space-x-2.5">
          <div className="p-1.5 rounded-md bg-success-bg text-success-fg shrink-0">
            <Terminal className="w-4 h-4" />
          </div>
          <div>
            <span className="font-bold text-fg">
              Router API Keys (<code className="font-mono text-[11px]">nr-api-...</code>)
            </span>
            <p className="text-[11px] text-fg-subtle mt-0.5 leading-relaxed">
              Used strictly to authenticate against Neko-Router's programmatic management API (
              <code className="font-mono">/api/...</code>). One Router API Key can own and manage
              multiple Secret Keys.
            </p>
          </div>
        </div>
      </div>
    </Card>
  </>
);
