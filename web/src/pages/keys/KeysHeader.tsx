import { Key, Plus, Terminal } from "lucide-react";
import type React from "react";
import { Button, Card, PageHeader } from "../../components/ui";

interface KeysHeaderProps {
  activeSubTab: "secret-keys" | "router-keys";
  setActiveSubTab: (tab: "secret-keys" | "router-keys") => void;
  secretKeysCount: number;
  routerApiKeysCount: number;
  onCreateSecretKey?: () => void;
  onCreateRouterKey?: () => void;
}

export const KeysHeader: React.FC<KeysHeaderProps> = ({
  activeSubTab,
  setActiveSubTab,
  secretKeysCount,
  routerApiKeysCount,
  onCreateSecretKey,
  onCreateRouterKey,
}) => (
  <>
    <PageHeader
      title="Endpoint & Keys"
      description="Manage Router Integration API Keys and AI Proxy Secret Keys independently with a 1-to-many relationship."
      actions={
        <>
          <Button
            variant="secondary"
            size="sm"
            onClick={onCreateRouterKey}
            aria-label="Create router key"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Create router key</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={onCreateSecretKey}
            aria-label="Create secret key"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Create secret key</span>
          </Button>
        </>
      }
    >
      <div className="inline-flex items-center gap-0.5 rounded-control border border-line bg-surface-2 p-0.5">
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={activeSubTab === "secret-keys"}
          onClick={() => setActiveSubTab("secret-keys")}
          className={`gap-1.5 rounded-control px-2.5 text-meta font-medium ${
            activeSubTab === "secret-keys"
              ? "bg-surface-1 text-fg hover:bg-surface-1"
              : "text-fg-subtle hover:bg-transparent hover:text-fg"
          }`}
        >
          <Key className="h-3.5 w-3.5" />
          <span>Secret keys</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-micro tabular-nums ${
              activeSubTab === "secret-keys"
                ? "bg-surface-3 text-fg-muted"
                : "bg-surface-2 text-fg-subtle"
            }`}
          >
            {secretKeysCount}
          </span>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          aria-pressed={activeSubTab === "router-keys"}
          onClick={() => setActiveSubTab("router-keys")}
          className={`gap-1.5 rounded-control px-2.5 text-meta font-medium ${
            activeSubTab === "router-keys"
              ? "bg-surface-1 text-fg hover:bg-surface-1"
              : "text-fg-subtle hover:bg-transparent hover:text-fg"
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
          <span>Router keys</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-micro tabular-nums ${
              activeSubTab === "router-keys"
                ? "bg-surface-3 text-fg-muted"
                : "bg-surface-2 text-fg-subtle"
            }`}
          >
            {routerApiKeysCount}
          </span>
        </Button>
      </div>
    </PageHeader>

    <Card className="grid gap-4 p-4 md:grid-cols-2">
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-brand-subtle text-brand-300">
          <Key className="h-4 w-4" />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-body-sm font-semibold text-fg">
            Secret keys <code className="font-mono text-micro text-fg-muted">sk-neko-...</code>
          </p>
          <p className="text-meta leading-relaxed text-fg-subtle">
            Used by AI clients and SDKs (OpenAI, Anthropic, Cursor, Cline) against{" "}
            <code className="font-mono text-micro text-fg-muted">/v1/chat/completions</code>,{" "}
            <code className="font-mono text-micro text-fg-muted">/v1/messages</code> and{" "}
            <code className="font-mono text-micro text-fg-muted">/v1/models</code>. Each secret key
            is owned by one API key.
          </p>
        </div>
      </div>

      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-surface-3 text-fg-muted">
          <Terminal className="h-4 w-4" />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-body-sm font-semibold text-fg">
            Router keys <code className="font-mono text-micro text-fg-muted">nr-api-...</code>
          </p>
          <p className="text-meta leading-relaxed text-fg-subtle">
            Authenticate against Neko-Router&apos;s programmatic management API (
            <code className="font-mono text-micro text-fg-muted">/api/...</code>). One router key
            can own and manage multiple secret keys.
          </p>
        </div>
      </div>
    </Card>
  </>
);
