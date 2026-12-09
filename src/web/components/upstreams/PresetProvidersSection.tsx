import { ChevronRight, Cpu, KeyRound, Radio, Rocket, RotateCw, Sparkles } from "lucide-react";
import type React from "react";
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
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
            <Rocket className="w-4 h-4 text-brand-400" />
            <span>OAuth Providers</span>
            <span className="text-xs font-normal text-fg-subtle">
              ({PRESET_PROVIDERS.filter((p) => p.category === "oauth").length})
            </span>
          </h3>
          <p className="text-[11px] text-fg-subtle mt-0.5">
            Connect accounts via official OAuth. Store multiple accounts with automatic round-robin
            request routing between active accounts.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-3.5">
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
              <div
                key={preset.id}
                className="relative p-4 rounded-xl skeuo-card hover:border-line transition-all flex flex-col justify-between group"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (connected) {
                      openConnectionsModal(connected);
                    } else {
                      openCreateModal(preset);
                    }
                  }}
                  className="absolute inset-0 rounded-xl cursor-pointer"
                  aria-label={isConnected ? `Manage ${preset.name}` : `Set up ${preset.name}`}
                />
                <div className="pointer-events-none">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-3">
                      <div
                        className={`w-10 h-10 rounded-lg ${preset.iconBg} flex items-center justify-center font-bold shadow-xs group-hover:scale-105 transition-transform overflow-hidden`}
                      >
                        {preset.id === "antigravity" ? (
                          <>
                            <img
                              src="https://antigravity.google/favicon.ico"
                              alt="Antigravity"
                              className="w-6 h-6 rounded object-contain"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                                const fallback =
                                  e.currentTarget.parentElement?.querySelector(
                                    ".antigravity-fallback",
                                  );
                                if (fallback) (fallback as HTMLElement).style.display = "block";
                              }}
                            />
                            <Rocket className="antigravity-fallback hidden w-5 h-5 text-fg" />
                          </>
                        ) : preset.id === "openai-codex" ? (
                          <OpenAIIcon className="w-5 h-5 text-fg" />
                        ) : (
                          <GithubIcon className="w-5 h-5 text-fg" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-1.5">
                          <h4 className="font-bold text-sm text-fg truncate">{preset.name}</h4>
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-4 text-fg-muted font-semibold border border-line-strong">
                            {preset.badge || "OAuth Flow"}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1.5 text-[11px] mt-0.5">
                          {isConnected ? (
                            <span className="inline-flex items-center text-success-fg font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-success-solid mr-1 animate-pulse" />
                              <span>
                                {activeKeysCount} of {totalKeysCount} Active Accounts
                              </span>
                            </span>
                          ) : (
                            <span className="text-fg-subtle">No accounts saved yet</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-fg-subtle mt-3 leading-relaxed">
                    {preset.description}
                  </p>
                </div>

                <div className="pointer-events-none mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-2">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-4 text-fg-subtle font-mono flex items-center space-x-1">
                      <RotateCw className="w-2.5 h-2.5" />
                      <span>Round-Robin</span>
                    </span>
                    {isConnected && connected && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openModelsModal(connected);
                        }}
                        className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-medium flex items-center space-x-1 cursor-pointer text-fg-muted hover:border-brand-500 pointer-events-auto"
                        title="Manage & toggle active models"
                      >
                        <Cpu className="w-3 h-3 text-brand-300" />
                        <span>Models</span>
                        {connected.totalModelsCount && connected.totalModelsCount > 0 ? (
                          <span className="font-bold text-success-fg">
                            {connected.enabledModelsCount || 0}/{connected.totalModelsCount}
                          </span>
                        ) : (
                          <span className="text-fg-subtle italic">None</span>
                        )}
                      </button>
                    )}
                  </div>
                  <span className="text-fg font-semibold group-hover:underline flex items-center space-x-1">
                    <span>
                      {isConnected
                        ? "Manage Accounts"
                        : preset.id === "antigravity"
                          ? "+ Setup Antigravity"
                          : preset.id === "openai-codex"
                            ? "+ Setup Codex"
                            : "+ Setup Copilot"}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
      </div>
    </section>

    {/* SECTION 3: API Providers (BandelBanget) — Exactly styled like OAuth Providers */}
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
            <Sparkles className="w-4 h-4 text-brand-300" />
            <span>API Providers</span>
            <span className="text-xs font-normal text-fg-subtle">
              ({PRESET_PROVIDERS.filter((p) => p.category === "api_provider").length})
            </span>
          </h3>
          <p className="text-[11px] text-fg-subtle mt-0.5">
            Pre-configured AI API providers. Choose between zero-key pass-through or custom key pool
            rotation.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-3.5">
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
              <div
                key={preset.id}
                className="relative p-4 rounded-xl skeuo-card hover:border-line transition-all flex flex-col justify-between group"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isFollow) {
                      openPassThroughModal(connected || null);
                    } else {
                      if (connected) {
                        openConnectionsModal(connected);
                      } else {
                        openCreateModal(preset);
                      }
                    }
                  }}
                  className="absolute inset-0 rounded-xl cursor-pointer"
                  aria-label={
                    isFollow
                      ? `Configure ${preset.name} pass-through`
                      : isConnected
                        ? `Manage ${preset.name}`
                        : `Set up ${preset.name}`
                  }
                />
                <div className="pointer-events-none">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-3">
                      <div
                        className={`w-10 h-10 rounded-lg ${preset.iconBg} flex items-center justify-center font-bold shadow-xs group-hover:scale-105 transition-transform overflow-hidden`}
                      >
                        <img
                          src="https://bandelbanget.xyz/favicon.ico"
                          alt="BandelBanget"
                          className="w-6 h-6 rounded object-contain"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                            const fallback =
                              e.currentTarget.parentElement?.querySelector(".bb-fallback");
                            if (fallback) (fallback as HTMLElement).style.display = "block";
                          }}
                        />
                        {isFollow ? (
                          <Radio className="bb-fallback hidden w-5 h-5 text-fg" />
                        ) : (
                          <KeyRound className="bb-fallback hidden w-5 h-5 text-fg" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-1.5">
                          <h4 className="font-bold text-sm text-fg truncate">{preset.name}</h4>
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-4 text-fg-muted font-semibold border border-line-strong">
                            {preset.badge || "API Provider"}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1.5 text-[11px] mt-0.5">
                          {isFollow ? (
                            (() => {
                              const linkedKeys = getPassThroughLinkedKeys(connected?.id);
                              const isActive = linkedKeys.length > 0;
                              return isActive ? (
                                <span className="inline-flex items-center text-success-fg font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-success-solid mr-1 animate-pulse" />
                                  <span>
                                    Pass-Through Active ({linkedKeys.length} Secret Key
                                    {linkedKeys.length > 1 ? "s" : ""})
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-fg-subtle font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-surface-4 mr-1" />
                                  <span>Inactive (Not Setup in Secret Keys)</span>
                                </span>
                              );
                            })()
                          ) : isConnected && activeKeysCount > 0 ? (
                            <span className="inline-flex items-center text-success-fg font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-success-solid mr-1 animate-pulse" />
                              <span>
                                {activeKeysCount} of {totalKeysCount} Active Keys
                              </span>
                            </span>
                          ) : (
                            <span className="text-fg-subtle">No API keys added yet</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-fg-subtle mt-3 leading-relaxed">
                    {preset.description}
                  </p>
                </div>

                <div className="pointer-events-none mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-2">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-4 text-fg-subtle font-mono flex items-center space-x-1">
                      {isFollow ? (
                        <Radio className="w-2.5 h-2.5 text-brand-300" />
                      ) : (
                        <RotateCw className="w-2.5 h-2.5" />
                      )}
                      <span>{isFollow ? "Pass-Through Mode" : "Round-Robin"}</span>
                    </span>
                    {isConnected && connected && !isFollow && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openModelsModal(connected);
                        }}
                        className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-medium flex items-center space-x-1 cursor-pointer text-fg-muted hover:border-brand-500 pointer-events-auto"
                        title="Manage & view models"
                      >
                        <Cpu className="w-3 h-3 text-brand-300" />
                        <span>Models</span>
                        {connected.totalModelsCount && connected.totalModelsCount > 0 ? (
                          <span className="font-bold text-success-fg">
                            {connected.enabledModelsCount || 0}/{connected.totalModelsCount}
                          </span>
                        ) : (
                          <span className="text-fg-subtle italic">None</span>
                        )}
                      </button>
                    )}
                  </div>
                  <span className="text-fg font-semibold group-hover:underline flex items-center space-x-1">
                    <span>
                      {isConnected
                        ? isFollow
                          ? "Manage Pass-Through"
                          : "Manage Keys"
                        : isFollow
                          ? "+ Setup Pass-Through"
                          : "+ Setup BandelBanget"}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
      </div>
    </section>
  </>
);
