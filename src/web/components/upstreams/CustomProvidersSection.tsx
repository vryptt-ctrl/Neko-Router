import { Bot, Cpu, Edit3, KeyRound, Layers, RotateCw, Trash2, Wifi } from "lucide-react";
import type React from "react";
import type { UpstreamKeyItem } from "../../lib/api";
import { Badge, Button, Card, EmptyState, IconButton } from "../ui";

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
    <div className="flex items-center justify-between">
      <div>
        <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
          <span>Custom Providers (OpenAI/Anthropic Compatible)</span>
          <span className="text-xs font-normal text-fg-subtle">
            ({filteredCustomUpstreams.length})
          </span>
        </h3>
      </div>
    </div>

    {filteredCustomUpstreams.length === 0 ? (
      <EmptyState
        className="rounded-xl border border-dashed border-line bg-surface-2"
        icon={<Layers className="w-8 h-8" />}
        title="No custom providers configured"
        description={
          'Click "+ Add OpenAI Compatible" or "+ Add Anthropic Compatible" to connect your custom proxy, Ryzumi AI, BandelBanget, or local endpoints.'
        }
      />
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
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

          return (
            <Card
              key={item.id}
              className="p-4 hover:border-line transition-all flex flex-col justify-between group"
            >
              {/* Top: Avatar/Icon, Name, Status, Badges */}
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-3 min-w-0">
                    <IconButton
                      label={`Manage ${item.name} keys`}
                      icon={<Bot className="w-5 h-5 text-brand-300" />}
                      variant="secondary"
                      onClick={() => openConnectionsModal(item)}
                      className="w-10 h-10 rounded-lg bg-gradient-to-b from-surface-2 to-surface-2 shadow-sm group-hover:scale-105 transition-transform shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-fg truncate">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openConnectionsModal(item)}
                          className="h-auto max-w-full truncate p-0 font-bold text-sm hover:bg-transparent hover:text-brand-300"
                        >
                          {item.name}
                        </Button>
                      </h4>
                      <div className="flex items-center space-x-1.5 mt-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openConnectionsModal(item)}
                          className="h-auto gap-1 p-0 text-[10px] font-semibold text-success-fg hover:bg-transparent hover:underline"
                          title="Manage or delete individual keys in pool"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-success-solid animate-pulse" />
                          <span>
                            {activeKeys}/{totalKeys} Keys
                          </span>
                        </Button>
                        <span className="text-fg">·</span>
                        <span className="text-[10px] uppercase font-bold text-fg-subtle">
                          {item.provider}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action controls */}
                  <div className="flex items-center space-x-1 shrink-0">
                    <IconButton
                      label="Manage & Delete Keys"
                      icon={<KeyRound className="w-3.5 h-3.5" />}
                      variant="ghost"
                      size="sm"
                      onClick={() => openConnectionsModal(item)}
                      className="text-brand-300 hover:bg-brand-subtle"
                    />
                    <IconButton
                      label="Edit Provider Settings"
                      icon={<Edit3 className="w-3.5 h-3.5" />}
                      variant="ghost"
                      size="sm"
                      onClick={() => openEditModal(item)}
                      className="text-fg-muted hover:text-brand-400"
                    />
                    <IconButton
                      label="Delete Entire Provider (All Keys & Settings)"
                      icon={<Trash2 className="w-3.5 h-3.5" />}
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(item.id, item.name)}
                      className="text-fg-subtle hover:text-danger-fg hover:bg-danger-bg"
                    />
                  </div>
                </div>

                {/* Base URL Subtitle */}
                <div className="mt-2.5 text-[11px] font-mono text-fg-subtle truncate bg-surface-2 px-2 py-1 rounded">
                  {item.baseUrl ||
                    (item.provider === "openai"
                      ? "https://api.openai.com/v1"
                      : "https://api.anthropic.com")}
                </div>

                {/* Quick Keys Preview & Per-Key Delete */}
                {item.keyEntries && item.keyEntries.length > 0 && (
                  <div className="mt-2">
                    <div className="flex items-center justify-between text-[10px]">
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
                        className="h-auto gap-1 p-0 font-medium text-brand-300 hover:bg-transparent hover:underline"
                      >
                        <span>
                          {expandedCardKeyIds[item.id]
                            ? "▾ Hide Key List"
                            : `▸ Quick Keys (${item.keyEntries.length})`}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openConnectionsModal(item)}
                        className="h-auto p-0 text-[10px] text-fg-subtle hover:bg-transparent hover:text-brand-400 hover:underline"
                      >
                        Batch Delete
                      </Button>
                    </div>

                    {expandedCardKeyIds[item.id] && (
                      <div className="mt-1.5 p-1.5 rounded-lg bg-surface-2 border border-line space-y-1 max-h-32 overflow-y-auto">
                        {item.keyEntries.map((ke, idx) => (
                          <div
                            key={ke.id || idx}
                            className="flex items-center justify-between px-1.5 py-1 rounded bg-surface-3 border border-line text-[11px]"
                          >
                            <div className="min-w-0 flex-1 flex items-center space-x-1.5 mr-2">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${ke.isActive ? "bg-success-solid" : "bg-surface-4"}`}
                              />
                              <span className="font-semibold text-fg truncate">
                                {ke.name || `Key #${idx + 1}`}
                              </span>
                              <span className="font-mono text-[10px] text-fg-subtle truncate">
                                {ke.maskedKey ||
                                  (ke.key ? `${ke.key.slice(0, 6)}...${ke.key.slice(-4)}` : "")}
                              </span>
                            </div>
                            <IconButton
                              label={`Delete "${ke.name || "this key"}"`}
                              icon={<Trash2 className="w-3 h-3" />}
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteKeyDirect(item.id, ke.id, ke.name);
                              }}
                              className="shrink-0 text-fg-subtle hover:text-danger-fg hover:bg-danger-bg"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Footer Details */}
              <div className="mt-4 pt-2.5 border-t border-line flex items-center justify-between text-xs">
                {/* Models pill */}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => openModelsModal(item)}
                  className="px-2 py-0.5 gap-1 text-[10px] font-medium"
                >
                  <Cpu className="w-3 h-3 text-brand-300" />
                  <span>Models</span>
                  {modelsCount > 0 ? (
                    <span className="font-bold text-success-fg">
                      {enabledCount}/{modelsCount}
                    </span>
                  ) : (
                    <span className="text-fg-subtle italic">Off</span>
                  )}
                </Button>

                {/* Round Robin pill */}
                <div className="flex items-center space-x-2">
                  {isRoundRobin ? (
                    <span title="Round-robin rotation across active keys">
                      <Badge tone="brand" className="gap-1 font-bold">
                        <RotateCw className="w-2.5 h-2.5" />
                        <span>RR</span>
                      </Badge>
                    </span>
                  ) : (
                    <Badge tone="neutral" className="font-medium">
                      Primary
                    </Badge>
                  )}

                  {/* Test connection */}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleTestConnection(item.id)}
                    disabled={testingId === item.id}
                    className="px-2 py-0.5 gap-1 text-[10px] font-medium"
                  >
                    <Wifi
                      className={`w-3 h-3 ${testingId === item.id ? "animate-pulse text-success-fg" : ""}`}
                    />
                    <span>{testingId === item.id ? "..." : "Test"}</span>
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
