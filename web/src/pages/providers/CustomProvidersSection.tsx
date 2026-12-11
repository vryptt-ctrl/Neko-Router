import { Bot, Cpu, Edit3, KeyRound, Layers, RotateCw, Trash2, Wifi } from "lucide-react";
import type React from "react";
import { Badge, Button, Card, EmptyState, IconButton } from "../../components/ui";
import type { UpstreamKeyItem } from "../../lib/api";

interface CustomProvidersSectionProps {
  filteredCustomUpstreams: UpstreamKeyItem[];
  openConnectionsModal: (item: UpstreamKeyItem) => void;
  openEditModal: (item: UpstreamKeyItem) => Promise<void> | void;
  handleDelete: (id: string, name?: string) => Promise<void> | void;
  expandedCardKeyIds: Record<string, boolean>;
  setExpandedCardKeyIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  handleDeleteKeyDirect: (
    upstreamId: string,
    keyId: string,
    keyName?: string,
  ) => Promise<void> | void;
  openModelsModal: (item: UpstreamKeyItem) => void;
  handleTestConnection: (id: string) => Promise<void> | void;
  testingId: string | null;
}

export const CustomProvidersSection: React.FC<CustomProvidersSectionProps> = ({
  filteredCustomUpstreams,
  openConnectionsModal,
  openEditModal,
  handleDelete,
  expandedCardKeyIds,
  setExpandedCardKeyIds,
  handleDeleteKeyDirect,
  openModelsModal,
  handleTestConnection,
  testingId,
}) => (
  <section className="space-y-3">
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-section font-semibold tracking-tight text-fg">
          <Layers className="h-4 w-4 text-fg-subtle" />
          <span>Custom Providers</span>
          <span className="font-mono text-meta font-normal tabular-nums text-fg-subtle">
            {filteredCustomUpstreams.length}
          </span>
        </h2>
        <p className="mt-0.5 text-meta text-fg-subtle">
          OpenAI and Anthropic compatible endpoints, proxies, and local nodes.
        </p>
      </div>
    </div>

    {filteredCustomUpstreams.length === 0 ? (
      <EmptyState
        className="rounded-card border border-dashed border-line bg-surface-1"
        icon={<Layers className="h-7 w-7" />}
        title="No custom providers configured"
        description='Use "Add OpenAI Compatible" or "Add Anthropic Compatible" to connect a proxy, hosted gateway, or local endpoint.'
      />
    ) : (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {filteredCustomUpstreams.map((item) => {
          const totalKeys =
            item.totalKeysCount ||
            item.keyEntries?.length ||
            item.apiKeys?.length ||
            (item.apiKey ? 1 : 0);
          const activeKeys =
            item.activeKeysCount ??
            (item.keyEntries ? item.keyEntries.filter((k) => k.isActive).length : totalKeys);
          const isRoundRobin = item.roundRobin !== false;
          const modelsCount = item.totalModelsCount || 0;
          const enabledCount = item.enabledModelsCount || 0;
          const baseUrl =
            item.baseUrl ||
            (item.provider === "openai"
              ? "https://api.openai.com/v1"
              : "https://api.anthropic.com");

          return (
            <Card
              key={item.id}
              className="group flex flex-col p-4 transition-colors hover:border-line-strong"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => openConnectionsModal(item)}
                    aria-label={`Manage ${item.name} keys`}
                    title="Manage key pool"
                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-control border border-line bg-surface-2 text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <Bot className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => openConnectionsModal(item)}
                      className="block max-w-full cursor-pointer truncate text-left text-body-sm font-semibold text-fg transition-colors hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      {item.name}
                    </button>
                    <div className="mt-0.5 flex items-center gap-1.5 text-micro text-fg-subtle">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${activeKeys > 0 ? "bg-success-solid" : "bg-fg-disabled"}`}
                      />
                      <button
                        type="button"
                        onClick={() => openConnectionsModal(item)}
                        title="Manage or delete individual keys in pool"
                        className="cursor-pointer font-mono tabular-nums transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                      >
                        {activeKeys}/{totalKeys} keys
                      </button>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase tracking-wider">{item.provider}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-0.5 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                  <IconButton
                    label="Manage and delete keys"
                    icon={<KeyRound className="h-3.5 w-3.5" />}
                    variant="ghost"
                    size="sm"
                    onClick={() => openConnectionsModal(item)}
                  />
                  <IconButton
                    label="Edit provider settings"
                    icon={<Edit3 className="h-3.5 w-3.5" />}
                    variant="ghost"
                    size="sm"
                    onClick={() => openEditModal(item)}
                  />
                  <IconButton
                    label="Delete entire provider (all keys and settings)"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(item.id, item.name)}
                    className="text-fg-subtle hover:bg-danger-bg hover:text-danger-fg"
                  />
                </div>
              </div>

              <div
                className="mt-3 truncate rounded-control border border-line-subtle bg-canvas px-2 py-1 font-mono text-micro text-fg-subtle"
                title={baseUrl}
              >
                {baseUrl}
              </div>

              {item.keyEntries && item.keyEntries.length > 0 && (
                <div className="mt-2">
                  <div className="flex items-center justify-between text-micro">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setExpandedCardKeyIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      className="h-auto gap-1 p-0 text-fg-muted hover:bg-transparent hover:text-fg"
                    >
                      <span>
                        {expandedCardKeyIds[item.id]
                          ? "Hide key list"
                          : `Quick keys (${item.keyEntries.length})`}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => openConnectionsModal(item)}
                      className="h-auto p-0 text-fg-subtle hover:bg-transparent hover:text-fg"
                    >
                      Batch delete
                    </Button>
                  </div>

                  {expandedCardKeyIds[item.id] && (
                    <div className="mt-1.5 max-h-32 divide-y divide-line-subtle overflow-y-auto rounded-control border border-line-subtle bg-canvas">
                      {item.keyEntries.map((ke, idx) => (
                        <div
                          key={ke.id || idx}
                          className="flex items-center justify-between gap-2 px-2 py-1"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${ke.isActive ? "bg-success-solid" : "bg-fg-disabled"}`}
                            />
                            <span className="truncate text-micro font-medium text-fg">
                              {ke.name || `Key #${idx + 1}`}
                            </span>
                            <span className="truncate font-mono text-micro text-fg-subtle">
                              {ke.maskedKey ||
                                (ke.key ? `${ke.key.slice(0, 6)}...${ke.key.slice(-4)}` : "")}
                            </span>
                          </div>
                          <IconButton
                            label={`Delete "${ke.name || "this key"}"`}
                            icon={<Trash2 className="h-3 w-3" />}
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteKeyDirect(item.id, ke.id, ke.name);
                            }}
                            className="shrink-0 text-fg-subtle hover:bg-danger-bg hover:text-danger-fg"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-subtle pt-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openModelsModal(item)}
                  className="gap-1"
                >
                  <Cpu className="h-3 w-3 text-fg-subtle" />
                  <span>Models</span>
                  {modelsCount > 0 ? (
                    <span className="font-mono tabular-nums text-fg">
                      {enabledCount}/{modelsCount}
                    </span>
                  ) : (
                    <span className="text-fg-subtle">Off</span>
                  )}
                </Button>

                <div className="flex items-center gap-2">
                  {isRoundRobin ? (
                    <Badge tone="neutral" className="gap-1 font-mono">
                      <RotateCw className="h-2.5 w-2.5" />
                      <span>RR</span>
                    </Badge>
                  ) : (
                    <Badge tone="neutral">Primary</Badge>
                  )}

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleTestConnection(item.id)}
                    disabled={testingId === item.id}
                    className="gap-1"
                  >
                    <Wifi className={`h-3 w-3 ${testingId === item.id ? "animate-pulse" : ""}`} />
                    <span>{testingId === item.id ? "Testing" : "Test"}</span>
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    )}
  </section>
);
