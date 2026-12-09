import {
  Cpu,
  Edit3,
  KeyRound,
  Layers,
  Radio,
  RotateCw,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Wifi,
} from "lucide-react";
import type React from "react";
import type { UpstreamKeyItem } from "../../lib/api";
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
  Th,
  Tr,
} from "../ui";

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
          <Th className="px-5 py-3">Provider</Th>
          <Th className="px-5 py-3">Alias / Name</Th>
          <Th className="px-5 py-3">Key Pool & Connections</Th>
          <Th className="px-5 py-3">Base URL</Th>
          <Th className="px-5 py-3">Weight</Th>
          <Th className="px-5 py-3">Model Routing</Th>
          <Th className="px-5 py-3">Status</Th>
          <Th className="px-5 py-3 text-right">Verification & Actions</Th>
        </Tr>
      </TableHead>
      <TableBody>
        {filteredTableUpstreams.length === 0 ? (
          <Tr className="hover:bg-transparent">
            <Td colSpan={8} className="px-5 text-center text-fg-subtle">
              <EmptyState
                icon={<Layers className="w-8 h-8" />}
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
              <Tr key={item.id}>
                <Td className="px-5 py-3.5">
                  <Badge
                    tone={item.provider === "openai" ? "success" : "warning"}
                    className="uppercase tracking-wider"
                  >
                    {item.provider}
                  </Badge>
                </Td>
                <Td className="px-5 py-3.5 font-medium text-fg">{item.name}</Td>
                <Td className="px-5 py-3.5">
                  {item.followUpstream ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openPassThroughModal(item)}
                      className="px-2.5 py-1 gap-1.5 text-[11px] text-brand-300 border-brand-500 hover:border-brand-500"
                      title="Pass-Through mode (client-supplied credentials)"
                    >
                      <Radio className="w-3.5 h-3.5 text-brand-300" />
                      <span className="font-semibold">Pass-Through</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => openConnectionsModal(item)}
                      className="px-2.5 py-1 gap-2 text-[11px] hover:border-brand-500"
                      title="Manage connection pool, toggle individual keys, and test connections"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-brand-400" />
                      <span className="font-semibold text-fg">
                        {activeKeys}/{totalKeys} Active
                      </span>
                      {isRoundRobin ? (
                        <span title="Round-robin rotation enabled for active keys">
                          <Badge tone="brand" className="px-1.5 py-0.2 text-[9px] font-bold">
                            <RotateCw className="w-2.5 h-2.5" />
                            <span>RR</span>
                          </Badge>
                        </span>
                      ) : (
                        <Badge tone="neutral" className="px-1.5 py-0.2 text-[9px] font-medium">
                          Primary
                        </Badge>
                      )}
                    </Button>
                  )}
                </Td>
                <Td className="px-5 py-3.5 text-fg-subtle">
                  {isAccountItem ? (
                    <Badge tone="neutral" className="font-mono">
                      Managed OAuth
                    </Badge>
                  ) : item.baseUrl ? (
                    <span
                      className="font-mono text-[11px] truncate max-w-[150px] inline-block"
                      title={item.baseUrl}
                    >
                      {item.baseUrl}
                    </span>
                  ) : (
                    <span className="text-[11px] text-fg-subtle italic">Default</span>
                  )}
                </Td>
                <Td className="px-5 py-3.5 font-semibold text-fg">{item.weight}x</Td>
                <Td className="px-5 py-3.5">
                  {item.followUpstream ? (
                    <div
                      className="flex items-center space-x-1.5"
                      title="Models dynamically follow upstream endpoint"
                    >
                      <Badge tone="brand" className="gap-1 font-medium">
                        <Radio className="w-2.5 h-2.5 text-brand-300" />
                        <span>Pass-Through</span>
                      </Badge>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openModelsModal(item)}
                        className="px-2 py-0.5 gap-1 text-[10px] font-medium"
                        title="View Upstream Models"
                      >
                        <Cpu className="w-3 h-3 text-brand-300" />
                        <span>Models</span>
                        {modelsCount > 0 ? (
                          <span className="ml-0.5 text-[10px] font-bold text-success-fg">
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
                      className="px-2.5 py-1 gap-1.5 text-[11px] font-medium"
                    >
                      <Cpu className="w-3.5 h-3.5 text-brand-300" />
                      <span>Models</span>
                      {modelsCount > 0 ? (
                        <span className="ml-1 text-[10px] font-bold text-success-fg">
                          {enabledCount}/{modelsCount}
                        </span>
                      ) : (
                        <span className="ml-1 text-[10px] text-fg-subtle italic">Off</span>
                      )}
                    </Button>
                  )}
                </Td>
                <Td className="px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => handleToggleActive(item)}
                    className="flex items-center space-x-1.5 focus:outline-none cursor-pointer"
                  >
                    {item.isActive ? (
                      <>
                        <ToggleRight className="w-5 h-5 text-success-fg" />
                        <span className="text-[11px] font-medium text-success-fg">Active</span>
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="w-5 h-5 text-fg-subtle" />
                        <span className="text-[11px] font-medium text-fg-subtle">Disabled</span>
                      </>
                    )}
                  </button>
                </Td>
                <Td className="px-5 py-3.5 text-right">
                  <div className="inline-flex items-center space-x-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTestConnection(item.id)}
                      disabled={testingId === item.id}
                      className="px-2.5 py-1 gap-1 text-[11px] text-fg-muted"
                    >
                      <Wifi
                        className={`w-3 h-3 ${testingId === item.id ? "animate-pulse text-success-fg" : ""}`}
                      />
                      <span>{testingId === item.id ? "Testing..." : "Test"}</span>
                    </Button>
                    <IconButton
                      label={item.followUpstream ? "Pass-Through Settings" : "Manage & Delete Keys"}
                      icon={
                        item.followUpstream ? (
                          <Radio className="w-3.5 h-3.5 text-brand-300" />
                        ) : (
                          <KeyRound className="w-3.5 h-3.5" />
                        )
                      }
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        item.followUpstream
                          ? openPassThroughModal(item)
                          : openConnectionsModal(item)
                      }
                      className="text-fg-muted hover:text-success-fg"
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
                </Td>
              </Tr>
            );
          })
        )}
      </TableBody>
    </TableShell>
  </Card>
);
