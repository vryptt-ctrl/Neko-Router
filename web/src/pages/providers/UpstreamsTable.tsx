import { Cpu, Edit3, KeyRound, Layers, Radio, RotateCw, Trash2, Wifi } from "lucide-react";
import type React from "react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  TableBody,
  TableHead,
  TableShell,
  Td,
  TdNumeric,
  Th,
  ThNumeric,
  Toggle,
  Tr,
} from "../../components/ui";
import type { UpstreamKeyItem } from "../../lib/api";

interface UpstreamsTableProps {
  filteredTableUpstreams: UpstreamKeyItem[];
  isOAuthUpstream: (item: UpstreamKeyItem) => boolean;
  openPassThroughModal: (item?: UpstreamKeyItem | null) => void;
  openConnectionsModal: (item: UpstreamKeyItem) => void;
  handleToggleActive: (item: UpstreamKeyItem) => Promise<void> | void;
  handleTestConnection: (id: string) => Promise<void> | void;
  testingId: string | null;
  openModelsModal: (item: UpstreamKeyItem) => void;
  openEditModal: (item: UpstreamKeyItem) => Promise<void> | void;
  handleDelete: (id: string, name?: string) => Promise<void> | void;
}

export const UpstreamsTable: React.FC<UpstreamsTableProps> = ({
  filteredTableUpstreams,
  isOAuthUpstream,
  openPassThroughModal,
  openConnectionsModal,
  handleToggleActive,
  handleTestConnection,
  testingId,
  openModelsModal,
  openEditModal,
  handleDelete,
}) => (
  <Card className="overflow-hidden">
    <TableShell>
      <TableHead>
        <Tr className="hover:bg-transparent">
          <Th>Provider</Th>
          <Th>Alias / Name</Th>
          <Th>Key pool</Th>
          <Th>Base URL</Th>
          <ThNumeric>Weight</ThNumeric>
          <Th>Model routing</Th>
          <Th>Status</Th>
          <Th className="text-right">Verification & actions</Th>
        </Tr>
      </TableHead>
      <TableBody>
        {filteredTableUpstreams.length === 0 ? (
          <Tr className="hover:bg-transparent">
            <Td colSpan={8} className="px-4 text-center text-fg-subtle">
              <EmptyState
                icon={<Layers className="h-7 w-7" />}
                title="No upstream providers configured"
                description="Add at least one OpenAI or Anthropic API key pool to allow Neko-Router to serve proxy requests."
              />
            </Td>
          </Tr>
        ) : (
          filteredTableUpstreams.map((item) => {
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
            const isAccountItem = isOAuthUpstream(item);

            return (
              <Tr key={item.id} className="group">
                <Td>
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-line bg-surface-2 text-fg-muted">
                      {item.followUpstream ? (
                        <Radio className="h-4 w-4" />
                      ) : isAccountItem ? (
                        <KeyRound className="h-4 w-4" />
                      ) : (
                        <Cpu className="h-4 w-4" />
                      )}
                    </span>
                    <Badge tone="neutral" className="uppercase tracking-wider">
                      {item.provider}
                    </Badge>
                  </div>
                </Td>
                <Td className="font-medium text-fg">{item.name}</Td>
                <Td>
                  {item.followUpstream ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openPassThroughModal(item)}
                      className="gap-1.5"
                      title="Pass-through mode (client-supplied credentials)"
                    >
                      <Radio className="h-3.5 w-3.5 text-fg-subtle" />
                      <span>Pass-through</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openConnectionsModal(item)}
                      className="gap-2"
                      title="Manage connection pool, toggle individual keys, and test connections"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-fg-subtle" />
                      <span className="font-mono tabular-nums">
                        {activeKeys}/{totalKeys} active
                      </span>
                      {isRoundRobin ? (
                        <Badge tone="neutral" className="gap-0.5 font-mono">
                          <RotateCw className="h-2.5 w-2.5" />
                          <span>RR</span>
                        </Badge>
                      ) : (
                        <Badge tone="neutral">Primary</Badge>
                      )}
                    </Button>
                  )}
                </Td>
                <Td className="text-fg-subtle">
                  {isAccountItem ? (
                    <Badge tone="neutral" className="font-mono">
                      Managed OAuth
                    </Badge>
                  ) : item.baseUrl ? (
                    <span
                      className="inline-block max-w-[180px] truncate font-mono text-micro"
                      title={item.baseUrl}
                    >
                      {item.baseUrl}
                    </span>
                  ) : (
                    <span className="text-micro italic text-fg-subtle">Default</span>
                  )}
                </Td>
                <TdNumeric className="font-semibold text-fg">{item.weight ?? 1}x</TdNumeric>
                <Td>
                  {item.followUpstream ? (
                    <div
                      className="flex items-center gap-1.5"
                      title="Models dynamically follow upstream endpoint"
                    >
                      <Badge tone="neutral" className="gap-1">
                        <Radio className="h-2.5 w-2.5" />
                        <span>Pass-through</span>
                      </Badge>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openModelsModal(item)}
                        className="gap-1"
                        title="View upstream models"
                      >
                        <Cpu className="h-3 w-3 text-fg-subtle" />
                        <span>Models</span>
                        {modelsCount > 0 ? (
                          <span className="font-mono tabular-nums text-fg">
                            {enabledCount}/{modelsCount}
                          </span>
                        ) : null}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openModelsModal(item)}
                      className="gap-1.5"
                    >
                      <Cpu className="h-3.5 w-3.5 text-fg-subtle" />
                      <span>Models</span>
                      {modelsCount > 0 ? (
                        <span className="font-mono tabular-nums text-fg">
                          {enabledCount}/{modelsCount}
                        </span>
                      ) : (
                        <span className="text-fg-subtle">Off</span>
                      )}
                    </Button>
                  )}
                </Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <Toggle
                      checked={Boolean(item.isActive)}
                      onChange={() => handleToggleActive(item)}
                      label={item.isActive ? `Disable ${item.name}` : `Enable ${item.name}`}
                    />
                    <span
                      className={`text-micro font-medium ${item.isActive ? "text-success-fg" : "text-fg-subtle"}`}
                    >
                      {item.isActive ? "Active" : "Disabled"}
                    </span>
                  </div>
                </Td>
                <Td className="text-right">
                  <div className="inline-flex items-center gap-1 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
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
                    <IconButton
                      label={
                        item.followUpstream ? "Pass-through settings" : "Manage and delete keys"
                      }
                      icon={
                        item.followUpstream ? (
                          <Radio className="h-3.5 w-3.5" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" />
                        )
                      }
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        item.followUpstream
                          ? openPassThroughModal(item)
                          : openConnectionsModal(item)
                      }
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
                      className="hover:bg-danger-bg hover:text-danger-fg"
                    />
                  </div>
                </Td>
              </Tr>
            );
          })
        )}
      </TableBody>
    </TableShell>
  </Card>
);
