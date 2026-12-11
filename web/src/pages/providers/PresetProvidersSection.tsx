import { ChevronRight, Cpu, KeyRound, Radio, Rocket, RotateCw, Sparkles } from "lucide-react";
import type React from "react";
import { Badge, Button, Card } from "../../components/ui";
import type { UpstreamKeyItem } from "../../lib/api";
import { GithubIcon, OpenAIIcon } from "./icons";
import { PRESET_PROVIDERS, type ProviderPreset } from "./presets";

interface PresetProvidersSectionProps {
  query: string;
  findUpstreamForPreset: (preset: ProviderPreset) => UpstreamKeyItem | undefined;
  openConnectionsModal: (item: UpstreamKeyItem) => void;
  openCreateModal: (preset: ProviderPreset) => void;
  openModelsModal: (item: UpstreamKeyItem) => void;
  openPassThroughModal: (item?: UpstreamKeyItem | null) => void;
  getPassThroughLinkedKeys: (upstreamId?: string) => unknown[];
}

const SectionHeading: React.FC<{
  icon: React.ReactNode;
  title: string;
  count: number;
  description: string;
}> = ({ icon, title, count, description }) => (
  <div className="flex items-end justify-between gap-3">
    <div className="min-w-0">
      <h2 className="flex items-center gap-2 text-section font-semibold tracking-tight text-fg">
        {icon}
        <span>{title}</span>
        <span className="font-mono text-meta font-normal tabular-nums text-fg-subtle">{count}</span>
      </h2>
      <p className="mt-0.5 text-meta text-fg-subtle">{description}</p>
    </div>
  </div>
);

export const PresetProvidersSection: React.FC<PresetProvidersSectionProps> = ({
  query,
  findUpstreamForPreset,
  openConnectionsModal,
  openCreateModal,
  openModelsModal,
  openPassThroughModal,
  getPassThroughLinkedKeys,
}) => (
  <>
    <section className="space-y-3">
      <SectionHeading
        icon={<Rocket className="h-4 w-4 text-fg-subtle" />}
        title="OAuth Providers"
        count={PRESET_PROVIDERS.filter((p) => p.category === "oauth").length}
        description="Connect accounts through official OAuth flows. Multiple accounts rotate automatically."
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {PRESET_PROVIDERS.filter((p) => p.category === "oauth")
          .filter((p) => !query || p.name.toLowerCase().includes(query) || p.id.includes(query))
          .map((preset) => {
            const connected = findUpstreamForPreset(preset);
            const isConnected = Boolean(connected);
            const activeKeysCount =
              connected?.activeKeysCount ??
              connected?.keyEntries?.filter((k) => k.isActive).length ??
              0;
            const totalKeysCount = connected?.totalKeysCount ?? connected?.keyEntries?.length ?? 0;

            return (
              <Card
                key={preset.id}
                className="group relative flex flex-col p-4 transition-colors hover:border-line-strong"
              >
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    if (connected) {
                      openConnectionsModal(connected);
                    } else {
                      openCreateModal(preset);
                    }
                  }}
                  className="absolute inset-0 h-auto rounded-card p-0 hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring/40"
                  aria-label={isConnected ? `Manage ${preset.name}` : `Set up ${preset.name}`}
                />
                <div className="pointer-events-none">
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-control border ${preset.iconBg}`}
                    >
                      {preset.id === "antigravity" ? (
                        <>
                          <img
                            src="https://antigravity.google/favicon.ico"
                            alt="Antigravity"
                            className="h-4 w-4 rounded object-contain"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                              const fallback =
                                e.currentTarget.parentElement?.querySelector(
                                  ".antigravity-fallback",
                                );
                              if (fallback) (fallback as HTMLElement).style.display = "block";
                            }}
                          />
                          <Rocket className="antigravity-fallback hidden h-4 w-4 text-fg" />
                        </>
                      ) : preset.id === "openai-codex" ? (
                        <OpenAIIcon className="h-4 w-4 text-fg" />
                      ) : (
                        <GithubIcon className="h-4 w-4 text-fg" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-body-sm font-semibold text-fg">
                          {preset.name}
                        </h3>
                        <Badge tone="neutral" className="shrink-0">
                          {preset.badge || "OAuth Flow"}
                        </Badge>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-micro">
                        {isConnected ? (
                          <span className="inline-flex items-center gap-1 font-mono text-success-fg tabular-nums">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-success-solid"
                            />
                            {activeKeysCount} of {totalKeysCount} active accounts
                          </span>
                        ) : (
                          <span className="text-fg-subtle">No accounts saved yet</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-meta leading-relaxed text-fg-subtle">
                    {preset.description}
                  </p>
                  <div
                    className="mt-2 truncate font-mono text-micro text-fg-subtle"
                    title={preset.baseUrl}
                  >
                    {preset.baseUrl}
                  </div>
                </div>

                <div className="pointer-events-none mt-3 flex items-center justify-between gap-2 border-t border-line-subtle pt-3">
                  <div className="flex items-center gap-1.5">
                    <Badge tone="neutral" className="gap-1 font-mono">
                      <RotateCw className="h-2.5 w-2.5" />
                      <span>Round-Robin</span>
                    </Badge>
                    {isConnected && connected && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openModelsModal(connected);
                        }}
                        className="pointer-events-auto gap-1"
                        title="Manage and toggle active models"
                      >
                        <Cpu className="h-3 w-3 text-fg-subtle" />
                        <span>Models</span>
                        {connected.totalModelsCount && connected.totalModelsCount > 0 ? (
                          <span className="font-mono tabular-nums text-fg">
                            {connected.enabledModelsCount || 0}/{connected.totalModelsCount}
                          </span>
                        ) : (
                          <span className="text-fg-subtle">None</span>
                        )}
                      </Button>
                    )}
                  </div>
                  <span className="flex items-center gap-0.5 text-meta font-medium text-fg-muted transition-colors group-hover:text-fg">
                    <span>
                      {isConnected
                        ? "Manage accounts"
                        : preset.id === "antigravity"
                          ? "Setup Antigravity"
                          : preset.id === "openai-codex"
                            ? "Setup Codex"
                            : "Setup Copilot"}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Card>
            );
          })}
      </div>
    </section>

    <section className="space-y-3">
      <SectionHeading
        icon={<Sparkles className="h-4 w-4 text-fg-subtle" />}
        title="API Providers"
        count={PRESET_PROVIDERS.filter((p) => p.category === "api_provider").length}
        description="Pre-configured API providers with zero-key pass-through or a custom key pool."
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {PRESET_PROVIDERS.filter((p) => p.category === "api_provider")
          .filter((p) => !query || p.name.toLowerCase().includes(query) || p.id.includes(query))
          .map((preset) => {
            const connected = findUpstreamForPreset(preset);
            const isConnected = Boolean(connected);
            const isFollow = preset.id === "bandelbanget-follow";
            const totalKeysCount = isFollow
              ? 0
              : (connected?.totalKeysCount ?? connected?.keyEntries?.length ?? 0);
            const activeKeysCount = isFollow
              ? 0
              : (connected?.activeKeysCount ??
                connected?.keyEntries?.filter((k) => k.isActive).length ??
                0);

            return (
              <Card
                key={preset.id}
                className="group relative flex flex-col p-4 transition-colors hover:border-line-strong"
              >
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    if (isFollow) {
                      openPassThroughModal(connected || null);
                    } else if (connected) {
                      openConnectionsModal(connected);
                    } else {
                      openCreateModal(preset);
                    }
                  }}
                  className="absolute inset-0 h-auto rounded-card p-0 hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring/40"
                  aria-label={
                    isFollow
                      ? `Configure ${preset.name} pass-through`
                      : isConnected
                        ? `Manage ${preset.name}`
                        : `Set up ${preset.name}`
                  }
                />
                <div className="pointer-events-none">
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-control border ${preset.iconBg}`}
                    >
                      <img
                        src="https://bandelbanget.xyz/favicon.ico"
                        alt="BandelBanget"
                        className="h-4 w-4 rounded object-contain"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                          const fallback =
                            e.currentTarget.parentElement?.querySelector(".bb-fallback");
                          if (fallback) (fallback as HTMLElement).style.display = "block";
                        }}
                      />
                      {isFollow ? (
                        <Radio className="bb-fallback hidden h-4 w-4 text-fg" />
                      ) : (
                        <KeyRound className="bb-fallback hidden h-4 w-4 text-fg" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-body-sm font-semibold text-fg">
                          {preset.name}
                        </h3>
                        <Badge tone="neutral" className="shrink-0">
                          {preset.badge || "API Provider"}
                        </Badge>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-micro">
                        {isFollow ? (
                          (() => {
                            const linkedKeys = getPassThroughLinkedKeys(connected?.id);
                            const isActive = linkedKeys.length > 0;
                            return isActive ? (
                              <span className="inline-flex items-center gap-1 font-mono text-success-fg tabular-nums">
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full bg-success-solid"
                                />
                                <span>
                                  Pass-through active ({linkedKeys.length} secret key
                                  {linkedKeys.length > 1 ? "s" : ""})
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-fg-subtle">
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full bg-fg-disabled"
                                />
                                <span>Inactive (not set up in Secret Keys)</span>
                              </span>
                            );
                          })()
                        ) : isConnected && activeKeysCount > 0 ? (
                          <span className="inline-flex items-center gap-1 font-mono text-success-fg tabular-nums">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-success-solid"
                            />
                            <span>
                              {activeKeysCount} of {totalKeysCount} active keys
                            </span>
                          </span>
                        ) : (
                          <span className="text-fg-subtle">No API keys added yet</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-meta leading-relaxed text-fg-subtle">
                    {preset.description}
                  </p>
                  <div
                    className="mt-2 truncate font-mono text-micro text-fg-subtle"
                    title={preset.baseUrl}
                  >
                    {preset.baseUrl}
                  </div>
                </div>

                <div className="pointer-events-none mt-3 flex items-center justify-between gap-2 border-t border-line-subtle pt-3">
                  <div className="flex items-center gap-1.5">
                    <Badge tone="neutral" className="gap-1 font-mono">
                      {isFollow ? (
                        <Radio className="h-2.5 w-2.5" />
                      ) : (
                        <RotateCw className="h-2.5 w-2.5" />
                      )}
                      <span>{isFollow ? "Pass-Through Mode" : "Round-Robin"}</span>
                    </Badge>
                    {isConnected && connected && !isFollow && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openModelsModal(connected);
                        }}
                        className="pointer-events-auto gap-1"
                        title="Manage and view models"
                      >
                        <Cpu className="h-3 w-3 text-fg-subtle" />
                        <span>Models</span>
                        {connected.totalModelsCount && connected.totalModelsCount > 0 ? (
                          <span className="font-mono tabular-nums text-fg">
                            {connected.enabledModelsCount || 0}/{connected.totalModelsCount}
                          </span>
                        ) : (
                          <span className="text-fg-subtle">None</span>
                        )}
                      </Button>
                    )}
                  </div>
                  <span className="flex items-center gap-0.5 text-meta font-medium text-fg-muted transition-colors group-hover:text-fg">
                    <span>
                      {isConnected
                        ? isFollow
                          ? "Manage pass-through"
                          : "Manage keys"
                        : isFollow
                          ? "Setup pass-through"
                          : "Setup BandelBanget"}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Card>
            );
          })}
      </div>
    </section>
  </>
);
