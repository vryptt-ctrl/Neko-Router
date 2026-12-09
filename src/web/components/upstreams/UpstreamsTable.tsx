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
  <div className="skeuo-card overflow-hidden">
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-line bg-surface-2 text-fg-subtle font-medium">
          <tr>
            <th className="px-5 py-3">Provider</th>
            <th className="px-5 py-3">Alias / Name</th>
            <th className="px-5 py-3">Key Pool & Connections</th>
            <th className="px-5 py-3">Base URL</th>
            <th className="px-5 py-3">Weight</th>
            <th className="px-5 py-3">Model Routing</th>
            <th className="px-5 py-3">Status</th>
            <th className="px-5 py-3 text-right">Verification & Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-subtle text-fg-muted">
          {filteredTableUpstreams.length === 0 ? (
            <tr>
              <td colSpan={8} className="px-5 py-12 text-center text-fg-subtle">
                <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p className="font-medium">No upstream providers configured</p>
                <p className="text-[11px] mt-1">
                  Add at least one OpenAI or Anthropic API key pool to allow Neko-Router to serve
                  proxy requests.
                </p>
              </td>
            </tr>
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
                <tr key={item.id} className="hover:bg-surface-3 transition-colors">
                  <td className="px-5 py-3.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${item.provider === "openai" ? "bg-success-bg text-success-fg border border-success-border" : "bg-warning-bg text-warning-fg border border-warning-border"}`}
                    >
                      {item.provider}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 font-medium text-fg">{item.name}</td>
                  <td className="px-5 py-3.5">
                    {item.followUpstream ? (
                      <button
                        type="button"
                        onClick={() => openPassThroughModal(item)}
                        className="skeuo-card-subtle px-2.5 py-1 rounded inline-flex items-center space-x-1.5 text-[11px] text-brand-300 border border-brand-500 hover:border-brand-500 transition-colors cursor-pointer"
                        title="Pass-Through mode (client-supplied credentials)"
                      >
                        <Radio className="w-3.5 h-3.5 text-brand-300" />
                        <span className="font-semibold">Pass-Through</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openConnectionsModal(item)}
                        className="skeuo-card-subtle px-2.5 py-1 rounded inline-flex items-center space-x-2 text-[11px] hover:border-brand-500 transition-colors cursor-pointer"
                        title="Manage connection pool, toggle individual keys, and test connections"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-brand-400" />
                        <span className="font-semibold text-fg">
                          {activeKeys}/{totalKeys} Active
                        </span>
                        {isRoundRobin ? (
                          <span
                            className="text-[9px] px-1.5 py-0.2 rounded bg-brand-subtle text-brand-300 font-bold border border-brand-500 flex items-center space-x-1"
                            title="Round-robin rotation enabled for active keys"
                          >
                            <RotateCw className="w-2.5 h-2.5 inline mr-0.5" />
                            <span>RR</span>
                          </span>
                        ) : (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-surface-4 text-fg-subtle font-medium border border-line-strong">
                            Primary
                          </span>
                        )}
                      </button>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-fg-subtle">
                    {isAccountItem ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-4 text-fg-subtle font-mono">
                        Managed OAuth
                      </span>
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
                  </td>
                  <td className="px-5 py-3.5 font-semibold text-fg">{item.weight}x</td>
                  <td className="px-5 py-3.5">
                    {item.followUpstream ? (
                      <div className="flex items-center space-x-1.5">
                        <span
                          className="text-[10px] px-2 py-0.5 rounded bg-brand-subtle text-brand-300 font-medium border border-brand-500 inline-flex items-center space-x-1"
                          title="Models dynamically follow upstream endpoint"
                        >
                          <Radio className="w-2.5 h-2.5 text-brand-300" />
                          <span>Pass-Through</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => openModelsModal(item)}
                          className="skeuo-btn px-2 py-0.5 rounded-md inline-flex items-center space-x-1 text-[10px] font-medium cursor-pointer"
                          title="View Upstream Models"
                        >
                          <Cpu className="w-3 h-3 text-brand-300" />
                          <span>Models</span>
                          {modelsCount > 0 ? (
                            <span className="ml-0.5 text-[10px] font-bold text-success-fg">
                              {enabledCount}/{modelsCount}
                            </span>
                          ) : null}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openModelsModal(item)}
                        className="skeuo-btn px-2.5 py-1 rounded-md inline-flex items-center space-x-1.5 text-[11px] font-medium cursor-pointer"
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
                      </button>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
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
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center space-x-1.5">
                      <button
                        type="button"
                        onClick={() => handleTestConnection(item.id)}
                        disabled={testingId === item.id}
                        className="skeuo-btn px-2.5 py-1 rounded-md text-fg-muted flex items-center space-x-1 text-[11px] cursor-pointer"
                      >
                        <Wifi
                          className={`w-3 h-3 ${testingId === item.id ? "animate-pulse text-success-fg" : ""}`}
                        />
                        <span>{testingId === item.id ? "Testing..." : "Test"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          item.followUpstream
                            ? openPassThroughModal(item)
                            : openConnectionsModal(item)
                        }
                        className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-success-fg cursor-pointer"
                        title={
                          item.followUpstream ? "Pass-Through Settings" : "Manage & Delete Keys"
                        }
                      >
                        {item.followUpstream ? (
                          <Radio className="w-3.5 h-3.5 text-brand-300" />
                        ) : (
                          <KeyRound className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-brand-400 cursor-pointer"
                        title="Edit Provider Settings"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id, item.name)}
                        className="p-1.5 rounded-md text-fg-subtle hover:text-danger-fg hover:bg-danger-bg cursor-pointer"
                        title="Delete Entire Provider (All Keys & Settings)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  </div>
);
