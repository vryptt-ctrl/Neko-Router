import { Loader2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import {
  apiRequest,
  type UpstreamKeyEntryItem,
  type UpstreamKeyItem,
  type UpstreamModelItem,
} from "../lib/api";
import { AntigravityModal } from "./upstreams/AntigravityModal";
import { CodexModal } from "./upstreams/CodexModal";
import { ConnectionsModal } from "./upstreams/ConnectionsModal";
import { CopilotModal } from "./upstreams/CopilotModal";
import { CustomProvidersSection } from "./upstreams/CustomProvidersSection";
import { ModelsModal } from "./upstreams/ModelsModal";
import { PassThroughModal } from "./upstreams/PassThroughModal";
import { PresetProvidersSection } from "./upstreams/PresetProvidersSection";
import { ProviderFormModal } from "./upstreams/ProviderFormModal";
import { ProviderHeader } from "./upstreams/ProviderHeader";
import type { FormKeyEntry, ProviderPreset } from "./upstreams/presets";
import { PRESET_PROVIDERS, parseJwtInfo } from "./upstreams/presets";
import { UpstreamsTable } from "./upstreams/UpstreamsTable";

export const UpstreamKeysTab: React.FC = () => {
  const [upstreams, setUpstreams] = useState<UpstreamKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");

  const [testingId, setTestingId] = useState<string | null>(null);

  // Add / Edit Modal State (9Router style)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUpstream, setEditingUpstream] = useState<UpstreamKeyItem | null>(null);
  const [activePreset, setActivePreset] = useState<ProviderPreset | null>(null);
  const [provider, setProvider] = useState<"openai" | "anthropic">("openai");
  const [alias, setAlias] = useState("");
  const [prefix, setPrefix] = useState("");
  const [apiType, setApiType] = useState("Chat Completions");
  const [formKeys, setFormKeys] = useState<FormKeyEntry[]>([
    { id: "k_1", name: "Prod Key", key: "", isActive: true, showSecret: false },
  ]);
  const [baseUrl, setBaseUrl] = useState("");
  const [weight, setWeight] = useState(1);
  const [roundRobin, setRoundRobin] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isAccountMode, setIsAccountMode] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [checkStatus, setCheckStatus] = useState<{
    success: boolean;
    latencyMs?: number;
    error?: string;
  } | null>(null);
  const [modalError, setModalError] = useState("");

  // Models Manager Modal State
  const [activeModelsUpstream, setActiveModelsUpstream] = useState<UpstreamKeyItem | null>(null);
  const [modelsList, setModelsList] = useState<UpstreamModelItem[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsSearch, setModelsSearch] = useState("");
  const [modelsError, setModelsError] = useState("");
  const [togglingModelId, setTogglingModelId] = useState<string | null>(null);

  // Dedicated Connections Manager Modal State (9Router style)
  const [activeConnectionsUpstream, setActiveConnectionsUpstream] =
    useState<UpstreamKeyItem | null>(null);
  const [connectionsList, setConnectionsList] = useState<UpstreamKeyEntryItem[]>([]);
  const [loadingConnections, setLoadingConnections] = useState(false);
  const [testingOneByOne, setTestingOneByOne] = useState(false);
  const [keyTestStatus, setKeyTestStatus] = useState<
    Record<string, { testing?: boolean; success?: boolean; latencyMs?: number; error?: string }>
  >({});
  const [isAddingConnection, setIsAddingConnection] = useState(false);
  const [newConnName, setNewConnName] = useState("");
  const [newConnKey, setNewConnKey] = useState("");
  const [newConnActive, setNewConnActive] = useState(true);
  const [addingConnError, setAddingConnError] = useState("");
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editingKeyName, setEditingKeyName] = useState("");
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [revealedKeyIds, setRevealedKeyIds] = useState<Record<string, boolean>>({});
  const [selectedConnKeyIds, setSelectedConnKeyIds] = useState<Set<string>>(new Set());
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [expandedCardKeyIds, setExpandedCardKeyIds] = useState<Record<string, boolean>>({});

  // Dedicated Mass Import in Connections Modal
  const [isMassImportOpen, setIsMassImportOpen] = useState(false);
  const [massImportText, setMassImportText] = useState("");
  const [massImportPrefix, setMassImportPrefix] = useState("API Key");
  const [massImportActive, setMassImportActive] = useState(true);
  const [massImportSkipDuplicates, setMassImportSkipDuplicates] = useState(true);
  const [massImportLoading, setMassImportLoading] = useState(false);
  const [massImportError, setMassImportError] = useState("");
  const [massImportSuccess, setMassImportSuccess] = useState("");

  // Quick Bulk Paste in Create/Edit Provider Modal
  const [isBulkPasteOpen, setIsBulkPasteOpen] = useState(false);
  const [bulkPasteText, setBulkPasteText] = useState("");

  // GitHub Copilot Device Code Flow State
  const [copilotModalOpen, setCopilotModalOpen] = useState(false);
  const [copilotDeviceInfo, setCopilotDeviceInfo] = useState<{
    device_code: string;
    user_code: string;
    verification_uri: string;
    interval: number;
    expires_in: number;
  } | null>(null);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotChecking, setCopilotChecking] = useState(false);
  const [copilotStatus, setCopilotStatus] = useState<"idle" | "polling" | "success" | "error">(
    "idle",
  );
  const [copilotStatusText, setCopilotStatusText] = useState("");
  const [copilotError, setCopilotError] = useState("");
  const [copilotCopied, setCopilotCopied] = useState(false);
  const [copilotTargetUpstream, setCopilotTargetUpstream] = useState<UpstreamKeyItem | null>(null);

  const copilotPollTimeoutRef = useRef<any>(null);
  const copilotPollingActiveRef = useRef<boolean>(false);
  const copilotDeviceInfoRef = useRef<typeof copilotDeviceInfo>(null);
  const copilotTargetUpstreamRef = useRef<UpstreamKeyItem | null>(null);
  const copilotIntervalSecRef = useRef<number>(6);

  // Antigravity Google OAuth Flow State
  const [antigravityModalOpen, setAntigravityModalOpen] = useState(false);
  const [antigravityAuthUrl, setAntigravityAuthUrl] = useState("");
  const [antigravityCode, setAntigravityCode] = useState("");
  const [antigravityLoading, setAntigravityLoading] = useState(false);
  const [antigravityStatus, setAntigravityStatus] = useState<
    "idle" | "authorizing" | "exchanging" | "success" | "error"
  >("idle");
  const [antigravityStatusText, setAntigravityStatusText] = useState("");
  const [antigravityError, setAntigravityError] = useState("");
  const [antigravityTargetUpstream, setAntigravityTargetUpstream] =
    useState<UpstreamKeyItem | null>(null);

  // OpenAI Codex OAuth Flow State
  const [codexModalOpen, setCodexModalOpen] = useState(false);
  const [codexAuthUrl, setCodexAuthUrl] = useState("");
  const [codexCodeVerifier, setCodexCodeVerifier] = useState("");
  const [codexCode, setCodexCode] = useState("");
  const [codexLoading, setCodexLoading] = useState(false);
  const [codexStatus, setCodexStatus] = useState<
    "idle" | "authorizing" | "polling" | "exchanging" | "success" | "error"
  >("idle");
  const [codexStatusText, setCodexStatusText] = useState("");
  const [codexError, setCodexError] = useState("");
  const [codexTargetUpstream, setCodexTargetUpstream] = useState<UpstreamKeyItem | null>(null);
  const [codexLocalPort, setCodexLocalPort] = useState(1455);

  // BandelBanget Pass-Through Modal State
  const [passThroughModalOpen, setPassThroughModalOpen] = useState(false);
  const [passThroughUpstream, setPassThroughUpstream] = useState<UpstreamKeyItem | null>(null);
  const [passThroughLoading, setPassThroughLoading] = useState(false);
  const [clientKeys, setClientKeys] = useState<any[]>([]);

  const getPassThroughLinkedKeys = (upstreamId?: string) => {
    return clientKeys.filter((ck) => {
      if (!ck.allowedProviders) return false;
      try {
        const list =
          typeof ck.allowedProviders === "string"
            ? JSON.parse(ck.allowedProviders)
            : ck.allowedProviders;
        if (Array.isArray(list)) {
          return (
            list.includes("up_bandelbanget_follow") ||
            (upstreamId && list.includes(upstreamId)) ||
            list.includes("bb")
          );
        }
      } catch (_e) {}
      return false;
    });
  };

  const loadUpstreams = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [upstreamsRes, clientKeysRes] = await Promise.all([
        apiRequest<{ upstreams: UpstreamKeyItem[] }>("/api/upstreams"),
        apiRequest<{ keys: any[] }>("/api/keys").catch(() => ({ keys: [] })),
      ]);
      const data = upstreamsRes;
      setUpstreams(data.upstreams);
      setClientKeys(clientKeysRes.keys || []);

      if (activeModelsUpstream) {
        const found = data.upstreams.find((u) => u.id === activeModelsUpstream.id);
        if (found) {
          setActiveModelsUpstream(found);
          setModelsList(found.models || []);
        }
      }

      if (activeConnectionsUpstream) {
        const found = data.upstreams.find((u) => u.id === activeConnectionsUpstream.id);
        if (found) {
          setActiveConnectionsUpstream(found);
          setConnectionsList(found.keyEntries || []);
        }
      }

      if (passThroughUpstream) {
        const found = data.upstreams.find((u) => u.id === passThroughUpstream.id);
        if (found) {
          setPassThroughUpstream(found);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const anyModalOpen =
    isModalOpen ||
    Boolean(activePreset) ||
    Boolean(activeModelsUpstream) ||
    Boolean(activeConnectionsUpstream) ||
    passThroughModalOpen ||
    Boolean(editingKeyId);

  useAutoRefresh(() => loadUpstreams(true), 30000, !anyModalOpen);

  useEffect(() => {
    loadUpstreams();
    return () => {
      copilotPollingActiveRef.current = false;
      if (copilotPollTimeoutRef.current) {
        clearTimeout(copilotPollTimeoutRef.current);
        copilotPollTimeoutRef.current = null;
      }
    };
  }, []);

  const closeCopilotModal = () => {
    copilotPollingActiveRef.current = false;
    if (copilotPollTimeoutRef.current) {
      clearTimeout(copilotPollTimeoutRef.current);
      copilotPollTimeoutRef.current = null;
    }
    setCopilotModalOpen(false);
    setCopilotChecking(false);
  };

  const applyCopilotAccount = async (
    token: string,
    accountLabel: string,
    target?: UpstreamKeyItem | null,
  ) => {
    const effectiveTarget =
      target || (activeConnectionsUpstream ? activeConnectionsUpstream : null);

    if (effectiveTarget) {
      const newEntry = {
        name: accountLabel,
        key: token,
        isActive: true,
      };
      const updatedEntries = [
        ...(effectiveTarget.keyEntries || []).map((k) => ({
          id: k.id,
          name: k.name,
          key: k.key,
          isActive: k.isActive,
        })),
        newEntry,
      ];

      await apiRequest(`/api/upstreams/${effectiveTarget.id}`, {
        method: "PUT",
        body: JSON.stringify({
          keyEntries: updatedEntries,
        }),
      });

      if (activeConnectionsUpstream && activeConnectionsUpstream.id === effectiveTarget.id) {
        setActiveConnectionsUpstream((prev) =>
          prev ? { ...prev, keyEntries: updatedEntries as any } : prev,
        );
        setConnectionsList((prev) => [
          ...prev,
          {
            id: `k_${Date.now()}`,
            name: accountLabel,
            maskedKey: `${token.slice(0, 6)}...${token.slice(-4)}`,
            isActive: true,
          },
        ]);
      }

      await loadUpstreams();
    } else if (isModalOpen) {
      setFormKeys((prev) => {
        const filtered = prev.filter((k) => k.key.trim().length > 0);
        return [
          ...filtered,
          {
            id: `k_${Date.now()}`,
            name: accountLabel,
            key: token,
            isActive: true,
            showSecret: false,
          },
        ];
      });
    } else {
      const existing = upstreams.find(
        (u) => u.baseUrl?.includes("githubcopilot.com") || u.name.toLowerCase().includes("copilot"),
      );
      if (existing) {
        const newEntry = {
          name: accountLabel,
          key: token,
          isActive: true,
        };
        const updatedEntries = [
          ...(existing.keyEntries || []).map((k) => ({
            id: k.id,
            name: k.name,
            key: k.key,
            isActive: k.isActive,
          })),
          newEntry,
        ];
        await apiRequest(`/api/upstreams/${existing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            keyEntries: updatedEntries,
          }),
        });
        await loadUpstreams();
      } else {
        const preset = PRESET_PROVIDERS.find((p) => p.id === "github-copilot");
        openCreateModal(preset);
        setFormKeys([
          {
            id: `k_${Date.now()}`,
            name: accountLabel,
            key: token,
            isActive: true,
            showSecret: false,
          },
        ]);
      }
    }
  };

  const checkCopilotToken = async (manual = false) => {
    const devInfo = copilotDeviceInfoRef.current;
    if (!devInfo?.device_code) return;
    if (manual) setCopilotChecking(true);

    try {
      const pollRes = await apiRequest<{
        status: "pending" | "slow_down" | "expired" | "success" | "error";
        accessToken?: string;
        username?: string;
        avatarUrl?: string;
        copilotActive?: boolean;
        interval?: number;
        error?: string;
      }>("/api/upstreams/copilot/poll-token", {
        method: "POST",
        body: JSON.stringify({ deviceCode: devInfo.device_code }),
      });

      if (!copilotPollingActiveRef.current) return;

      if (pollRes.status === "success" && pollRes.accessToken) {
        copilotPollingActiveRef.current = false;
        if (copilotPollTimeoutRef.current) {
          clearTimeout(copilotPollTimeoutRef.current);
          copilotPollTimeoutRef.current = null;
        }
        setCopilotStatus("success");
        const accountLabel = `@${pollRes.username || "github-user"}`;
        setCopilotStatusText(`Successfully connected as ${accountLabel}!`);

        await applyCopilotAccount(
          pollRes.accessToken,
          accountLabel,
          copilotTargetUpstreamRef.current,
        );

        setTimeout(() => {
          closeCopilotModal();
        }, 1800);
        return;
      }

      if (pollRes.status === "slow_down") {
        copilotIntervalSecRef.current = Math.max(
          copilotIntervalSecRef.current + 5,
          pollRes.interval || 10,
        );
        setCopilotStatusText(
          `Waiting for authorization on GitHub (pacing: ${copilotIntervalSecRef.current}s)...`,
        );
      } else if (pollRes.status === "pending") {
        setCopilotStatus("polling");
        setCopilotStatusText("Waiting for authorization on GitHub...");
      } else if (pollRes.status === "expired" || pollRes.status === "error") {
        copilotPollingActiveRef.current = false;
        setCopilotStatus("error");
        setCopilotError(pollRes.error || "Authorization expired or was denied.");
        return;
      }
    } catch (e: any) {
      console.warn("Copilot poll request error:", e);
    } finally {
      if (manual) setCopilotChecking(false);
    }

    if (copilotPollingActiveRef.current) {
      copilotPollTimeoutRef.current = setTimeout(() => {
        checkCopilotToken(false);
      }, copilotIntervalSecRef.current * 1000);
    }
  };

  const startCopilotOAuth = async (targetUpstream?: UpstreamKeyItem | null) => {
    // Clear any previous active polling
    copilotPollingActiveRef.current = false;
    if (copilotPollTimeoutRef.current) {
      clearTimeout(copilotPollTimeoutRef.current);
      copilotPollTimeoutRef.current = null;
    }

    const effectiveTarget =
      targetUpstream || (activeConnectionsUpstream ? activeConnectionsUpstream : null);
    setCopilotTargetUpstream(effectiveTarget);
    copilotTargetUpstreamRef.current = effectiveTarget;

    setCopilotLoading(true);
    setCopilotError("");
    setCopilotStatus("idle");
    setCopilotStatusText("Requesting GitHub verification code...");
    setCopilotCopied(false);
    setCopilotModalOpen(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        device_code: string;
        user_code: string;
        verification_uri: string;
        interval: number;
        expires_in: number;
        error?: string;
      }>("/api/upstreams/copilot/device-code", { method: "POST" });

      if (!res.success || !res.device_code) {
        throw new Error(res.error || "Failed to retrieve authorization code from GitHub");
      }

      setCopilotDeviceInfo(res);
      copilotDeviceInfoRef.current = res;
      setCopilotLoading(false);
      setCopilotStatus("polling");
      setCopilotStatusText("Waiting for authorization on GitHub...");

      // Auto-copy code to clipboard
      try {
        await navigator.clipboard.writeText(res.user_code);
        setCopilotCopied(true);
      } catch (_e) {}

      // Safe pacing interval (minimum 6 seconds to avoid GitHub's tight rate limiter)
      const baseInterval = Math.max(6, (res.interval || 5) + 1);
      copilotIntervalSecRef.current = baseInterval;
      copilotPollingActiveRef.current = true;

      // Start recursive polling loop
      copilotPollTimeoutRef.current = setTimeout(() => {
        checkCopilotToken(false);
      }, baseInterval * 1000);
    } catch (err: any) {
      setCopilotLoading(false);
      setCopilotStatus("error");
      setCopilotError(err?.message || "Failed to connect to GitHub server");
    }
  };

  const startAntigravityOAuth = async (targetUpstream?: UpstreamKeyItem | null) => {
    setAntigravityTargetUpstream(targetUpstream || null);
    setAntigravityLoading(true);
    setAntigravityError("");
    setAntigravityCode("");
    setAntigravityStatus("idle");
    setAntigravityStatusText("Generating Google OAuth URL...");
    setAntigravityModalOpen(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        authUrl: string;
        redirectUri?: string;
        error?: string;
      }>("/api/upstreams/antigravity/auth-url", { method: "POST" });

      if (!res.success || !res.authUrl) {
        throw new Error(res.error || "Failed to generate Antigravity authorization URL");
      }

      setAntigravityAuthUrl(res.authUrl);
      setAntigravityLoading(false);
      setAntigravityStatus("authorizing");
      setAntigravityStatusText("Ready for Google Sign-In authorization.");
    } catch (err: any) {
      setAntigravityLoading(false);
      setAntigravityStatus("error");
      setAntigravityError(err?.message || "Failed to connect to Antigravity authorization service");
    }
  };

  const handleExchangeAntigravity = async () => {
    if (!antigravityCode.trim()) {
      setAntigravityError(
        "Please paste the authorization code, redirected callback URL, or active ya29 token",
      );
      return;
    }

    setAntigravityLoading(true);
    setAntigravityError("");
    setAntigravityStatus("exchanging");
    setAntigravityStatusText("Exchanging code for Google credentials...");

    try {
      const res = await apiRequest<{
        success: boolean;
        accessToken: string;
        refreshToken?: string;
        expiresIn?: number;
        email?: string;
        name?: string;
        projectId?: string;
        error?: string;
      }>("/api/upstreams/antigravity/exchange", {
        method: "POST",
        body: JSON.stringify({ code: antigravityCode.trim() }),
      });

      if (!res.success || !res.accessToken) {
        throw new Error(res.error || "Failed to exchange authorization code");
      }

      const accountLabel = res.email
        ? `@${res.email}`
        : res.name
          ? `@${res.name}`
          : "@antigravity-account";
      setAntigravityStatus("success");
      setAntigravityStatusText(`Successfully connected as ${accountLabel}!`);

      const newEntry = {
        name: accountLabel,
        key: res.accessToken,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresIn ? Date.now() + res.expiresIn * 1000 : undefined,
        isActive: true,
      };

      const effectiveTarget =
        antigravityTargetUpstream || (activeConnectionsUpstream ? activeConnectionsUpstream : null);
      if (effectiveTarget) {
        const updatedEntries = [
          ...(effectiveTarget.keyEntries || []).map((k) => ({
            id: k.id,
            name: k.name,
            key: k.key,
            refreshToken: k.refreshToken,
            expiresAt: k.expiresAt,
            isActive: k.isActive,
          })),
          newEntry,
        ];
        await apiRequest(`/api/upstreams/${effectiveTarget.id}`, {
          method: "PUT",
          body: JSON.stringify({
            keyEntries: updatedEntries,
          }),
        });

        if (activeConnectionsUpstream && activeConnectionsUpstream.id === effectiveTarget.id) {
          setActiveConnectionsUpstream((prev) =>
            prev ? { ...prev, keyEntries: updatedEntries as any } : prev,
          );
          setConnectionsList((prev) => [
            ...prev,
            {
              id: `k_${Date.now()}`,
              name: accountLabel,
              maskedKey: `${res.accessToken.slice(0, 6)}...${res.accessToken.slice(-4)}`,
              isActive: true,
            },
          ]);
        }

        await loadUpstreams();
      } else if (isModalOpen) {
        setFormKeys((prev) => {
          const filtered = prev.filter((k) => k.key.trim().length > 0);
          return [
            ...filtered,
            {
              id: `k_${Date.now()}`,
              name: accountLabel,
              key: res.accessToken,
              refreshToken: res.refreshToken,
              expiresAt: res.expiresIn ? Date.now() + res.expiresIn * 1000 : undefined,
              isActive: true,
              showSecret: false,
            },
          ];
        });
      } else {
        const existing = upstreams.find(
          (u) =>
            u.baseUrl?.includes("cloudcode-pa.googleapis.com") ||
            u.name.toLowerCase().includes("antigravity"),
        );
        if (existing) {
          await apiRequest(`/api/upstreams/${existing.id}`, {
            method: "PUT",
            body: JSON.stringify({
              keyEntries: [
                ...(existing.keyEntries || []).map((k) => ({
                  id: k.id,
                  name: k.name,
                  key: k.key,
                  refreshToken: k.refreshToken,
                  expiresAt: k.expiresAt,
                  isActive: k.isActive,
                })),
                newEntry,
              ],
            }),
          });
          await loadUpstreams();
        } else {
          const preset = PRESET_PROVIDERS.find((p) => p.id === "antigravity");
          openCreateModal(preset);
          setFormKeys([
            {
              id: `k_${Date.now()}`,
              name: accountLabel,
              key: res.accessToken,
              refreshToken: res.refreshToken,
              expiresAt: res.expiresIn ? Date.now() + res.expiresIn * 1000 : undefined,
              isActive: true,
              showSecret: false,
            },
          ]);
        }
      }

      setTimeout(() => {
        setAntigravityModalOpen(false);
      }, 1800);
    } catch (err: any) {
      setAntigravityStatus("error");
      setAntigravityError(err?.message || "Code exchange failed");
    } finally {
      setAntigravityLoading(false);
    }
  };

  const applyCodexAccount = async (newEntry: any, targetUpstream?: UpstreamKeyItem | null) => {
    const effectiveTarget =
      targetUpstream || (activeConnectionsUpstream ? activeConnectionsUpstream : null);
    if (effectiveTarget) {
      const updatedEntries = [
        ...(effectiveTarget.keyEntries || []).map((k) => ({
          id: k.id,
          name: k.name,
          key: k.key,
          refreshToken: k.refreshToken,
          expiresAt: k.expiresAt,
          isActive: k.isActive,
        })),
        newEntry,
      ];
      await apiRequest(`/api/upstreams/${effectiveTarget.id}`, {
        method: "PUT",
        body: JSON.stringify({
          keyEntries: updatedEntries,
        }),
      });

      if (activeConnectionsUpstream && activeConnectionsUpstream.id === effectiveTarget.id) {
        setActiveConnectionsUpstream((prev) =>
          prev ? { ...prev, keyEntries: updatedEntries as any } : prev,
        );
        setConnectionsList((prev) => [
          ...prev,
          {
            id: `k_${Date.now()}`,
            name: newEntry.name,
            maskedKey: `${newEntry.key.slice(0, 6)}...${newEntry.key.slice(-4)}`,
            isActive: true,
          },
        ]);
      }

      await loadUpstreams();
    } else if (isModalOpen) {
      setFormKeys((prev) => {
        const filtered = prev.filter((k) => k.key.trim().length > 0);
        return [
          ...filtered,
          {
            id: `k_${Date.now()}`,
            name: newEntry.name,
            key: newEntry.key,
            refreshToken: newEntry.refreshToken,
            expiresAt: newEntry.expiresAt,
            isActive: true,
            showSecret: false,
          },
        ];
      });
    } else {
      const existing = upstreams.find(
        (u) =>
          u.baseUrl?.includes("chatgpt.com/backend-api/codex") ||
          u.name.toLowerCase().includes("codex"),
      );
      if (existing) {
        await apiRequest(`/api/upstreams/${existing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            keyEntries: [
              ...(existing.keyEntries || []).map((k) => ({
                id: k.id,
                name: k.name,
                key: k.key,
                refreshToken: k.refreshToken,
                expiresAt: k.expiresAt,
                isActive: k.isActive,
              })),
              newEntry,
            ],
          }),
        });
        await loadUpstreams();
      } else {
        const preset = PRESET_PROVIDERS.find((p) => p.id === "openai-codex");
        openCreateModal(preset);
        setFormKeys([
          {
            id: `k_${Date.now()}`,
            name: newEntry.name,
            key: newEntry.key,
            refreshToken: newEntry.refreshToken,
            expiresAt: newEntry.expiresAt,
            isActive: true,
            showSecret: false,
          },
        ]);
      }
    }
  };

  const startCodexOAuth = async (targetUpstream?: UpstreamKeyItem | null) => {
    setCodexTargetUpstream(targetUpstream || null);
    setCodexLoading(true);
    setCodexError("");
    setCodexCode("");
    setCodexStatus("idle");
    setCodexStatusText("Starting local listener on port 1455...");
    setCodexModalOpen(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        authUrl: string;
        state: string;
        codeVerifier: string;
        localPort: number;
        serverRunning: boolean;
        error?: string;
      }>("/api/upstreams/codex/auth-url", { method: "POST" });

      if (!res.success || !res.authUrl) {
        throw new Error(res.error || "Failed to initialize OpenAI Codex authorization");
      }

      setCodexAuthUrl(res.authUrl);
      setCodexCodeVerifier(res.codeVerifier);
      setCodexLocalPort(res.localPort || 1455);
      setCodexLoading(false);
      setCodexStatus("authorizing");
      setCodexStatusText("Waiting for OpenAI authorization callback on http://localhost:1455...");

      // Start polling status for automatic local callback capture
      const pollTimer = setInterval(async () => {
        try {
          const statusRes = await apiRequest<{
            success: boolean;
            status: "pending" | "done" | "error" | "expired";
            result?: {
              accessToken: string;
              refreshToken?: string;
              expiresAt?: number;
              email?: string;
              name?: string;
            };
            error?: string;
          }>(`/api/upstreams/codex/status?state=${encodeURIComponent(res.state)}`);

          if (statusRes.status === "done" && statusRes.result) {
            clearInterval(pollTimer);
            const tokens = statusRes.result;
            const accountLabel = tokens.email
              ? `@${tokens.email}`
              : tokens.name
                ? `@${tokens.name}`
                : "@openai-codex";
            setCodexStatus("success");
            setCodexStatusText(`Successfully connected as ${accountLabel}!`);

            const newEntry = {
              name: accountLabel,
              key: tokens.accessToken,
              refreshToken: tokens.refreshToken,
              expiresAt: tokens.expiresAt,
              isActive: true,
            };

            await applyCodexAccount(newEntry, targetUpstream);
            setTimeout(() => {
              setCodexModalOpen(false);
            }, 1800);
          } else if (statusRes.status === "error") {
            clearInterval(pollTimer);
            setCodexStatus("error");
            setCodexError(statusRes.error || "Authorization failed");
          }
        } catch {
          // Retry
        }
      }, 2000);

      // Timeout after 5 minutes
      setTimeout(() => {
        clearInterval(pollTimer);
      }, 300_000);
    } catch (err: any) {
      setCodexLoading(false);
      setCodexStatus("error");
      setCodexError(err?.message || "Failed to connect to Codex authorization service");
    }
  };

  const handleExchangeCodex = async () => {
    if (!codexCode.trim()) {
      setCodexError(
        "Please paste the authorization code, redirected callback URL, or active ChatGPT token",
      );
      return;
    }

    setCodexLoading(true);
    setCodexError("");
    setCodexStatus("exchanging");
    setCodexStatusText("Verifying credentials...");

    try {
      const trimmed = codexCode.trim();
      let res: any;

      if (trimmed.startsWith("eyJ") && !trimmed.includes("http") && !trimmed.includes("code=")) {
        // Direct JWT Access token import
        res = await apiRequest<{
          success: boolean;
          accessToken: string;
          email?: string;
          name?: string;
          expiresAt?: number;
          error?: string;
        }>("/api/upstreams/codex/import-token", {
          method: "POST",
          body: JSON.stringify({ accessToken: trimmed }),
        });
      } else {
        // Exchange code with PKCE
        res = await apiRequest<{
          success: boolean;
          accessToken: string;
          refreshToken?: string;
          expiresAt?: number;
          email?: string;
          name?: string;
          error?: string;
        }>("/api/upstreams/codex/exchange", {
          method: "POST",
          body: JSON.stringify({
            code: trimmed,
            codeVerifier: codexCodeVerifier,
          }),
        });
      }

      if (!res.success || !res.accessToken) {
        throw new Error(res.error || "Failed to exchange or verify credentials");
      }

      const accountLabel = res.email
        ? `@${res.email}`
        : res.name
          ? `@${res.name}`
          : "@openai-codex";
      setCodexStatus("success");
      setCodexStatusText(`Successfully connected as ${accountLabel}!`);

      const newEntry = {
        name: accountLabel,
        key: res.accessToken,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
        isActive: true,
      };

      await applyCodexAccount(newEntry, codexTargetUpstream);

      setTimeout(() => {
        setCodexModalOpen(false);
      }, 1800);
    } catch (err: any) {
      setCodexStatus("error");
      setCodexError(err?.message || "Verification failed");
    } finally {
      setCodexLoading(false);
    }
  };

  const handleGenerateAlias = async () => {
    try {
      const data = await apiRequest<{ alias: string }>("/api/upstreams/generate-alias");
      setAlias(data.alias);
      setPrefix(data.alias.slice(0, 8).toLowerCase());
    } catch (_e) {
      const rand = `node-${Math.floor(100 + Math.random() * 900)}`;
      setAlias(rand);
      setPrefix(rand);
    }
  };

  const openCreateModal = (preset?: Partial<ProviderPreset> | "openai" | "anthropic") => {
    setEditingUpstream(null);
    setCheckStatus(null);
    setModalError("");

    const presetObj = typeof preset === "object" ? (preset as ProviderPreset) : null;
    setActivePreset(presetObj);

    if (
      typeof preset === "object" &&
      (preset.id === "bandelbanget-follow" || Boolean((preset as any).followUpstream))
    ) {
      const found = upstreams.find(
        (u) => Boolean(u.followUpstream) || u.id === "up_bandelbanget_follow",
      );
      openPassThroughModal(found || null);
      return;
    }

    const isAntigravity = typeof preset === "object" && preset.id === "antigravity";
    const isCopilot = typeof preset === "object" && preset.id === "github-copilot";
    const isCodex = typeof preset === "object" && preset.id === "openai-codex";
    const isAccount =
      typeof preset === "object" &&
      (preset.authType === "oauth" ||
        preset.category === "oauth" ||
        isCopilot ||
        isAntigravity ||
        isCodex);
    setIsAccountMode(Boolean(isAccount));

    if (preset === "anthropic") {
      setProvider("anthropic");
      setAlias("Anthropic Claude");
      setPrefix("claude");
      setBaseUrl("https://api.anthropic.com");
    } else if (preset === "openai" || !preset) {
      setProvider("openai");
      setAlias("");
      setPrefix("");
      setBaseUrl("https://api.openai.com/v1");
      handleGenerateAlias();
    } else {
      setProvider(preset.provider || "openai");
      setAlias(preset.name ? (isAccount ? `${preset.name} Pool` : preset.name) : "");
      setPrefix(
        (preset.id === "github-copilot"
          ? "copilot"
          : preset.id === "antigravity"
            ? "antigravity"
            : preset.id === "openai-codex"
              ? "codex"
              : preset.id || preset.name || "node"
        )
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 12),
      );
      setBaseUrl(preset.baseUrl || "");
    }

    setApiType("Chat Completions");
    setWeight(1);
    setRoundRobin(true);
    setFormKeys([
      {
        id: `k_${Date.now()}`,
        name: isAntigravity
          ? "@google-account"
          : isCopilot
            ? "@github-account"
            : isCodex
              ? "@openai-account"
              : isAccount
                ? "@account"
                : "Prod Key",
        key: "",
        isActive: true,
        showSecret: false,
      },
    ]);
    setIsModalOpen(true);
  };

  const openEditModal = async (item: UpstreamKeyItem) => {
    setEditingUpstream(item);
    // Only associate with presets if it's explicitly the official template provider or an OAuth provider
    let matchedPreset: ProviderPreset | null = null;
    if (
      item.id === "up_bandelbanget_follow" ||
      (Boolean(item.followUpstream) && item.name.toLowerCase() === "bandelbanget")
    ) {
      matchedPreset = PRESET_PROVIDERS.find((p) => p.id === "bandelbanget-follow") || null;
    } else if (item.id === "up_bandelbanget_input") {
      matchedPreset = PRESET_PROVIDERS.find((p) => p.id === "bandelbanget-input") || null;
    } else if (isOAuthUpstream(item)) {
      matchedPreset =
        PRESET_PROVIDERS.find(
          (p) =>
            p.id === item.id ||
            (p.domainMatch && item.baseUrl?.toLowerCase().includes(p.domainMatch)) ||
            p.name.toLowerCase() === item.name.toLowerCase(),
        ) || null;
    }
    setActivePreset(matchedPreset);
    setProvider(item.provider);
    setAlias(item.name);
    setPrefix(item.prefix || "");
    setBaseUrl(item.baseUrl || "");
    setApiType(item.provider === "anthropic" ? "Anthropic Messages" : "Chat Completions");
    setWeight(item.weight || 1);
    setRoundRobin(item.roundRobin !== false);
    setCheckStatus(null);
    setModalError("");
    const isAcc = isOAuthUpstream(item);
    setIsAccountMode(Boolean(isAcc));
    setIsModalOpen(true);

    try {
      const res = await apiRequest<{ upstream: UpstreamKeyItem }>(`/api/upstreams/${item.id}`);
      if (res.upstream?.keyEntries && res.upstream.keyEntries.length > 0) {
        setFormKeys(
          res.upstream.keyEntries.map((e, idx) => ({
            id: e.id || `k_${idx + 1}`,
            name: e.name || (isAcc ? `Account #${idx + 1}` : `API Key #${idx + 1}`),
            key: e.key || "",
            isActive: e.isActive !== false,
            showSecret: false,
            jwtInfo: parseJwtInfo(e.key || ""),
          })),
        );
      } else {
        const fallback = res.upstream?.apiKey || item.apiKey || "";
        setFormKeys([
          {
            id: "k_1",
            name: isAcc ? "Account #1" : "Prod Key",
            key: fallback,
            isActive: true,
            showSecret: false,
            jwtInfo: parseJwtInfo(fallback),
          },
        ]);
      }
    } catch (_e) {
      setFormKeys([
        {
          id: "k_1",
          name: isAcc ? "Account #1" : "Prod Key",
          key: item.apiKey || "",
          isActive: true,
          showSecret: false,
          jwtInfo: parseJwtInfo(item.apiKey || ""),
        },
      ]);
    }
  };

  const handleKeyNameChange = (index: number, val: string) => {
    const updated = [...formKeys];
    const target = updated[index];
    if (!target) return;
    updated[index] = { ...target, name: val };
    setFormKeys(updated);
  };

  const handleKeyValChange = (index: number, val: string) => {
    const currentItem = formKeys[index];
    if (!currentItem) return;

    if (val.includes("\n") || val.includes(",")) {
      const splitKeys = val
        .split(/[\n,]+/)
        .map((k) => k.trim())
        .filter(Boolean);
      if (splitKeys.length > 1) {
        const updated = [...formKeys];
        const newItems: FormKeyEntry[] = splitKeys.map((k, i) => {
          const jwt = parseJwtInfo(k);
          return {
            id: `k_${Date.now()}_${i}`,
            name:
              jwt?.email ||
              (i === 0 && currentItem.name && !currentItem.name.includes("user@email.com")
                ? currentItem.name
                : isAccountMode
                  ? `Account #${updated.length + i}`
                  : `API Key #${updated.length + i}`),
            key: k,
            isActive: true,
            showSecret: false,
            jwtInfo: jwt,
          };
        });
        updated.splice(index, 1, ...newItems);
        setFormKeys(updated);
        return;
      }
    }

    const updated = [...formKeys];
    const target = updated[index];
    if (!target) return;

    const jwt = parseJwtInfo(val);
    const prevName = target.name || "";
    let newName = prevName;
    if (
      jwt?.email &&
      (prevName.includes("Account #") || prevName.includes("user@email.com") || !prevName)
    ) {
      newName = jwt.email;
    }

    updated[index] = {
      ...target,
      name: newName,
      key: val,
      testResult: null,
      jwtInfo: jwt,
    };
    setFormKeys(updated);
  };

  const handleToggleKeyActive = (index: number) => {
    const updated = [...formKeys];
    const target = updated[index];
    if (!target) return;
    updated[index] = { ...target, isActive: !target.isActive };
    setFormKeys(updated);
  };

  const handleToggleShowSecret = (index: number) => {
    const updated = [...formKeys];
    const target = updated[index];
    if (!target) return;
    updated[index] = { ...target, showSecret: !target.showSecret };
    setFormKeys(updated);
  };

  const handleAddKey = () => {
    const nextNum = formKeys.length + 1;
    setFormKeys([
      ...formKeys,
      {
        id: `k_${Date.now()}`,
        name: isAccountMode ? `Account #${nextNum}` : `API Key #${nextNum}`,
        key: "",
        isActive: true,
        showSecret: false,
      },
    ]);
  };

  const handleRemoveKey = (index: number) => {
    if (formKeys.length <= 1) {
      setFormKeys([
        {
          id: `k_${Date.now()}`,
          name: isAccountMode ? "Account #1" : "Primary Key",
          key: "",
          isActive: true,
          showSecret: false,
        },
      ]);
      return;
    }
    setFormKeys(formKeys.filter((_, i) => i !== index));
  };

  // Check connection button inside Modal (9Router style)
  const handleCheckConnectionInModal = async () => {
    const firstKey = formKeys.find((k) => k.key.trim().length > 0);
    if (!firstKey) {
      setModalError("Please enter an API key to check connection");
      return;
    }

    setCheckingConnection(true);
    setCheckStatus(null);
    setModalError("");

    try {
      const res = await apiRequest<{
        success: boolean;
        latencyMs?: number;
        error?: string;
      }>("/api/upstreams/test-key", {
        method: "POST",
        body: JSON.stringify({
          provider,
          baseUrl: baseUrl || null,
          apiKey: firstKey.key.trim(),
        }),
      });

      setCheckStatus(res);
    } catch (e: any) {
      setCheckStatus({ success: false, error: e.message || "Connection check failed" });
    } finally {
      setCheckingConnection(false);
    }
  };

  const handleSaveUpstream = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError("");

    const cleanKeys = formKeys
      .filter((k) => k.key.trim().length > 0)
      .map((k, idx) => ({
        id: k.id || `key_${Date.now()}_${idx}`,
        name: k.name.trim() || `API Key #${idx + 1}`,
        key: k.key.trim(),
        isActive: k.isActive,
      }));

    if (cleanKeys.length === 0) {
      setModalError(
        isAccountMode
          ? "Please connect or provide at least one GitHub Copilot account"
          : "Please provide at least one valid API Key",
      );
      return;
    }

    const resolvedName = isAccountMode
      ? alias?.trim() ||
        (activePreset?.id === "antigravity"
          ? "Antigravity Pool"
          : activePreset?.id === "openai-codex"
            ? "OpenAI Codex Pool"
            : "GitHub Copilot Pool")
      : alias.trim();

    const resolvedPrefix = isAccountMode
      ? prefix?.trim() ||
        (activePreset?.id === "antigravity"
          ? "antigravity"
          : activePreset?.id === "openai-codex"
            ? "codex"
            : "copilot")
      : prefix
        ? prefix.trim()
        : null;

    const resolvedBaseUrl = isAccountMode
      ? baseUrl ||
        (activePreset?.id === "antigravity"
          ? "https://daily-cloudcode-pa.googleapis.com"
          : activePreset?.id === "openai-codex"
            ? "https://chatgpt.com/backend-api/codex/responses"
            : "https://api.githubcopilot.com")
      : baseUrl || undefined;

    setSaving(true);
    try {
      if (editingUpstream) {
        await apiRequest(`/api/upstreams/${editingUpstream.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            provider,
            name: resolvedName,
            prefix: resolvedPrefix,
            keyEntries: cleanKeys,
            baseUrl: resolvedBaseUrl || null,
            weight,
            roundRobin,
          }),
        });
      } else {
        await apiRequest("/api/upstreams", {
          method: "POST",
          body: JSON.stringify({
            id: activePreset?.id === "bandelbanget-input" ? "up_bandelbanget_input" : undefined,
            provider,
            name: resolvedName,
            prefix: resolvedPrefix,
            keyEntries: cleanKeys,
            baseUrl: resolvedBaseUrl,
            weight,
            roundRobin,
          }),
        });
      }
      setIsModalOpen(false);
      await loadUpstreams();
    } catch (err: any) {
      setModalError(err.message || "Failed to save upstream provider");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: UpstreamKeyItem) => {
    try {
      await apiRequest(`/api/upstreams/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (id: string, name?: string) => {
    if (
      !confirm(
        `Are you sure you want to completely remove the provider ${name ? `"${name}"` : ""}? All its configured keys, models, and settings will be deleted.\n\n(Tip: If you only want to delete specific keys, click the "Keys" button instead).`,
      )
    )
      return;
    try {
      await apiRequest(`/api/upstreams/${id}`, { method: "DELETE" });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteKeyDirect = async (upstreamId: string, keyId: string, keyName?: string) => {
    if (!confirm(`Are you sure you want to delete ${keyName ? `"${keyName}"` : "this key"}?`))
      return;
    try {
      await apiRequest(`/api/upstreams/${upstreamId}/keys/${keyId}`, {
        method: "DELETE",
      });
      await loadUpstreams();
    } catch (e: any) {
      alert(e.message || "Failed to delete key");
    }
  };

  const handleTestConnection = async (id: string) => {
    setTestingId(id);
    try {
      await apiRequest(`/api/upstreams/${id}/test`, { method: "POST" });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
    } finally {
      setTestingId(null);
    }
  };

  const openPassThroughModal = (item?: UpstreamKeyItem | null) => {
    setPassThroughUpstream(item || null);
    setPassThroughModalOpen(true);
  };

  const handleEnablePassThrough = async () => {
    setPassThroughLoading(true);
    try {
      await apiRequest("/api/upstreams", {
        method: "POST",
        body: JSON.stringify({
          provider: "openai",
          name: "BandelBanget",
          prefix: "bb",
          baseUrl: "https://bandelbanget.xyz/v1",
          followUpstream: true,
          apiKey: "",
          keyEntries: [],
        }),
      });
      await loadUpstreams();
      const updated = await apiRequest<{ upstreams: UpstreamKeyItem[] }>("/api/upstreams");
      const found = updated.upstreams.find(
        (u) => Boolean(u.followUpstream) || u.id === "up_bandelbanget_follow",
      );
      setPassThroughUpstream(found || null);
    } catch (e: any) {
      alert(e?.message || "Failed to enable Pass-Through");
    } finally {
      setPassThroughLoading(false);
    }
  };

  const handleDisablePassThrough = async () => {
    if (!passThroughUpstream) return;
    if (!confirm("Are you sure you want to disable and remove this Pass-Through provider?")) return;
    setPassThroughLoading(true);
    try {
      await apiRequest(`/api/upstreams/${passThroughUpstream.id}`, {
        method: "DELETE",
      });
      await loadUpstreams();
      setPassThroughUpstream(null);
      setPassThroughModalOpen(false);
    } catch (e: any) {
      alert(e?.message || "Failed to disable Pass-Through");
    } finally {
      setPassThroughLoading(false);
    }
  };

  // --- Dedicated Connections Management Modal (9Router style) ---
  const openConnectionsModal = async (item: UpstreamKeyItem) => {
    if (item.followUpstream) {
      openPassThroughModal(item);
      return;
    }

    setActiveConnectionsUpstream(item);
    setConnectionsList(item.keyEntries || []);
    setKeyTestStatus({});
    setIsAddingConnection(false);
    setIsMassImportOpen(false);
    setMassImportText("");
    setMassImportError("");
    setMassImportSuccess("");
    setNewConnName("");
    setNewConnKey("");
    setNewConnActive(true);
    setAddingConnError("");
    setSelectedConnKeyIds(new Set());
    setDeletingBatch(false);
    setLoadingConnections(true);

    try {
      const res = await apiRequest<{ upstream: UpstreamKeyItem }>(`/api/upstreams/${item.id}`);
      if (res.upstream) {
        setActiveConnectionsUpstream(res.upstream);
        setConnectionsList(res.upstream.keyEntries || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingConnections(false);
    }
  };

  const handleToggleConnectionKey = async (keyId: string, currentActive: boolean) => {
    if (!activeConnectionsUpstream) return;

    setConnectionsList((prev) =>
      prev.map((k) => (k.id === keyId ? { ...k, isActive: !currentActive } : k)),
    );

    try {
      await apiRequest(`/api/upstreams/${activeConnectionsUpstream.id}/keys/toggle`, {
        method: "POST",
        body: JSON.stringify({ keyId, isActive: !currentActive }),
      });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
      setConnectionsList(connectionsList);
    }
  };

  const handleToggleRoundRobinInConnections = async () => {
    if (!activeConnectionsUpstream) return;
    const nextVal = !activeConnectionsUpstream.roundRobin;

    setActiveConnectionsUpstream({
      ...activeConnectionsUpstream,
      roundRobin: nextVal,
    });

    try {
      await apiRequest(`/api/upstreams/${activeConnectionsUpstream.id}`, {
        method: "PATCH",
        body: JSON.stringify({ roundRobin: nextVal }),
      });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
    }
  };

  const handleTestKeyInConnections = async (keyId: string) => {
    if (!activeConnectionsUpstream) return;

    setKeyTestStatus((prev) => ({
      ...prev,
      [keyId]: { testing: true },
    }));

    try {
      const res = await apiRequest<{
        success: boolean;
        latencyMs?: number;
        error?: string;
      }>(`/api/upstreams/${activeConnectionsUpstream.id}/keys/${keyId}/test`, {
        method: "POST",
      });

      setKeyTestStatus((prev) => ({
        ...prev,
        [keyId]: { testing: false, ...res },
      }));
    } catch (e: any) {
      setKeyTestStatus((prev) => ({
        ...prev,
        [keyId]: { testing: false, success: false, error: e.message || "Test failed" },
      }));
    }
  };

  const handleTestOneByOne = async () => {
    if (!activeConnectionsUpstream) return;
    setTestingOneByOne(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        results: Array<{
          id: string;
          name: string;
          success: boolean;
          latencyMs?: number;
          error?: string;
        }>;
      }>(`/api/upstreams/${activeConnectionsUpstream.id}/test-all`, {
        method: "POST",
      });

      const nextStatus: Record<
        string,
        { testing?: boolean; success?: boolean; latencyMs?: number; error?: string }
      > = {};
      for (const r of res.results) {
        nextStatus[r.id] = {
          testing: false,
          success: r.success,
          latencyMs: r.latencyMs,
          error: r.error,
        };
      }
      setKeyTestStatus(nextStatus);
    } catch (e: any) {
      console.error(e);
    } finally {
      setTestingOneByOne(false);
    }
  };

  const handleSaveNewConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConnectionsUpstream) return;
    setAddingConnError("");

    const trimmedKey = newConnKey.trim();
    if (!trimmedKey) {
      setAddingConnError("API key cannot be empty");
      return;
    }

    try {
      const res = await apiRequest<{
        success: boolean;
        addedCount: number;
        totalKeysCount: number;
        activeKeysCount: number;
        keyEntries: UpstreamKeyEntryItem[];
      }>(`/api/upstreams/${activeConnectionsUpstream.id}/keys`, {
        method: "POST",
        body: JSON.stringify({
          name: newConnName.trim() || undefined,
          key: trimmedKey,
          isActive: newConnActive,
        }),
      });

      if (res.keyEntries) {
        setConnectionsList(res.keyEntries);
      }
      setIsAddingConnection(false);
      setNewConnName("");
      setNewConnKey("");
      setNewConnActive(true);
      await loadUpstreams();
    } catch (err: any) {
      setAddingConnError(err.message || "Failed to add API key");
    }
  };

  const handleDeleteConnectionKey = async (keyId: string, name?: string) => {
    if (!activeConnectionsUpstream) return;

    if (!confirm(`Are you sure you want to remove ${name ? `"${name}"` : "this connection key"}?`))
      return;

    try {
      const res = await apiRequest<{
        success: boolean;
        keyEntries: UpstreamKeyEntryItem[];
      }>(`/api/upstreams/${activeConnectionsUpstream.id}/keys/${keyId}`, {
        method: "DELETE",
      });

      if (res.keyEntries) {
        setConnectionsList(res.keyEntries);
      } else {
        setConnectionsList((prev) => prev.filter((k) => k.id !== keyId));
      }
      setSelectedConnKeyIds((prev) => {
        const next = new Set(prev);
        next.delete(keyId);
        return next;
      });
      await loadUpstreams();
    } catch (e: any) {
      alert(e.message || "Failed to delete connection key");
      await loadUpstreams();
    }
  };

  const handleDeleteSelectedConnectionKeys = async () => {
    if (!activeConnectionsUpstream || selectedConnKeyIds.size === 0) return;
    const count = selectedConnKeyIds.size;
    if (!confirm(`Are you sure you want to delete ${count} selected key(s)?`)) return;

    setDeletingBatch(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        keyEntries: UpstreamKeyEntryItem[];
      }>(`/api/upstreams/${activeConnectionsUpstream.id}/keys/delete-batch`, {
        method: "POST",
        body: JSON.stringify({ keyIds: Array.from(selectedConnKeyIds) }),
      });

      if (res.keyEntries) {
        setConnectionsList(res.keyEntries);
      } else {
        setConnectionsList((prev) => prev.filter((k) => !selectedConnKeyIds.has(k.id)));
      }
      setSelectedConnKeyIds(new Set());
      await loadUpstreams();
    } catch (e: any) {
      alert(e.message || "Failed to delete selected keys");
    } finally {
      setDeletingBatch(false);
    }
  };

  const handleStartRenameKey = (keyId: string, currentName: string) => {
    setEditingKeyId(keyId);
    setEditingKeyName(currentName);
  };

  const handleSaveRenameKey = async (keyId: string) => {
    if (!activeConnectionsUpstream) return;
    const newName = editingKeyName.trim();
    if (!newName) {
      setEditingKeyId(null);
      return;
    }
    const updated = connectionsList.map((k) => (k.id === keyId ? { ...k, name: newName } : k));
    setConnectionsList(updated);
    setEditingKeyId(null);

    try {
      await apiRequest(`/api/upstreams/${activeConnectionsUpstream.id}`, {
        method: "PUT",
        body: JSON.stringify({
          keyEntries: updated.map((k) => ({
            id: k.id,
            name: k.name,
            key: k.key,
            isActive: k.isActive,
          })),
        }),
      });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
      await loadUpstreams();
    }
  };

  const handleCopyKey = (keyId: string, keyVal?: string) => {
    if (!keyVal) return;
    navigator.clipboard.writeText(keyVal);
    setCopiedKeyId(keyId);
    setTimeout(() => setCopiedKeyId(null), 1800);
  };

  const toggleRevealKey = (keyId: string) => {
    setRevealedKeyIds((prev) => ({ ...prev, [keyId]: !prev[keyId] }));
  };

  const detectedKeysCount = useMemo(() => {
    if (!massImportText || !massImportText.trim()) return 0;
    const lines = massImportText.split(/\r?\n/);
    let count = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.includes(",") && !trimmed.includes(":")) {
        const parts = trimmed
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean);
        count += parts.length;
      } else {
        count += 1;
      }
    }
    return count;
  }, [massImportText]);

  const handleMassImportKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConnectionsUpstream) return;
    setMassImportError("");
    setMassImportSuccess("");

    if (detectedKeysCount === 0) {
      setMassImportError("Please paste at least one valid API key");
      return;
    }

    setMassImportLoading(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        importedCount: number;
        duplicatesSkipped: number;
        message: string;
        keyEntries: UpstreamKeyEntryItem[];
      }>(`/api/upstreams/${activeConnectionsUpstream.id}/keys/import`, {
        method: "POST",
        body: JSON.stringify({
          rawKeys: massImportText,
          namePrefix: massImportPrefix.trim() || "API Key",
          defaultActive: massImportActive,
          skipDuplicates: massImportSkipDuplicates,
        }),
      });

      if (res.keyEntries) {
        setConnectionsList(res.keyEntries);
      }
      setMassImportSuccess(res.message || `Successfully imported ${res.importedCount} keys`);
      setMassImportText("");
      await loadUpstreams();
    } catch (err: any) {
      setMassImportError(err.message || "Failed to import keys");
    } finally {
      setMassImportLoading(false);
    }
  };

  const handleBulkPasteIntoForm = () => {
    if (!bulkPasteText.trim()) return;
    const lines = bulkPasteText.split(/\r?\n/);
    const newItems: FormKeyEntry[] = [];
    let count = formKeys.length;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.includes(",") && !trimmed.includes(":")) {
        const parts = trimmed
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean);
        for (const p of parts) {
          count++;
          const cleanKey = p.replace(/^["']|["']$/g, "").trim();
          const jwt = parseJwtInfo(cleanKey);
          newItems.push({
            id: `k_${Date.now()}_${count}`,
            name: jwt?.email || (isAccountMode ? `Account #${count}` : `API Key #${count}`),
            key: cleanKey,
            isActive: true,
            showSecret: false,
            jwtInfo: jwt,
          });
        }
      } else {
        const match = trimmed.match(/^([^:=]+)[:=]\s*(.+)$/);
        if (match) {
          const rawKey = match[2]!.trim().replace(/^[,"';]+|[,"';]+$/g, "");
          const jwt = parseJwtInfo(rawKey);
          newItems.push({
            id: `k_${Date.now()}_${++count}`,
            name: match[1]!.trim(),
            key: rawKey,
            isActive: true,
            showSecret: false,
            jwtInfo: jwt,
          });
        } else {
          const cleanKey = trimmed.replace(/^[,"';]+|[,"';]+$/g, "");
          const jwt = parseJwtInfo(cleanKey);
          newItems.push({
            id: `k_${Date.now()}_${++count}`,
            name: jwt?.email || (isAccountMode ? `Account #${count}` : `API Key #${count}`),
            key: cleanKey,
            isActive: true,
            showSecret: false,
            jwtInfo: jwt,
          });
        }
      }
    }

    if (newItems.length > 0) {
      const existing = formKeys.filter((k) => k.key.trim().length > 0);
      setFormKeys([...existing, ...newItems]);
      setBulkPasteText("");
      setIsBulkPasteOpen(false);
    }
  };

  // --- Models Management Modal ---
  const openModelsModal = (item: UpstreamKeyItem) => {
    setActiveModelsUpstream(item);
    setModelsList(item.models || []);
    setModelsSearch("");
    setModelsError("");
  };

  const handleFetchModels = async () => {
    if (!activeModelsUpstream) return;
    setFetchingModels(true);
    setModelsError("");

    try {
      const res = await apiRequest<{
        success: boolean;
        models: UpstreamModelItem[];
        count: number;
        enabledCount: number;
        error?: string;
      }>(`/api/upstreams/${activeModelsUpstream.id}/fetch-models`, {
        method: "POST",
      });

      if (!res.success) {
        throw new Error(res.error || "Failed to fetch models");
      }

      setModelsList(res.models);
      await loadUpstreams();
    } catch (err: any) {
      setModelsError(err.message || "Failed to fetch models from provider");
    } finally {
      setFetchingModels(false);
    }
  };

  const handleToggleModel = async (modelId: string, currentEnabled: boolean) => {
    if (!activeModelsUpstream) return;
    setTogglingModelId(modelId);

    const updated = modelsList.map((m) =>
      m.id === modelId ? { ...m, enabled: !currentEnabled } : m,
    );
    setModelsList(updated);

    try {
      await apiRequest(`/api/upstreams/${activeModelsUpstream.id}/models/toggle`, {
        method: "POST",
        body: JSON.stringify({ modelId, enabled: !currentEnabled }),
      });
      await loadUpstreams();
    } catch (err) {
      console.error(err);
      setModelsList(modelsList);
    } finally {
      setTogglingModelId(null);
    }
  };

  const handleToggleAllModels = async (enableAll: boolean) => {
    if (!activeModelsUpstream) return;
    const updated = modelsList.map((m) => ({ ...m, enabled: enableAll }));
    setModelsList(updated);

    try {
      await apiRequest(`/api/upstreams/${activeModelsUpstream.id}/models/toggle`, {
        method: "POST",
        body: JSON.stringify(enableAll ? { enableAll: true } : { disableAll: true }),
      });
      await loadUpstreams();
    } catch (err) {
      console.error(err);
      setModelsList(modelsList);
    }
  };

  const filteredModels = modelsList.filter((m) =>
    m.id.toLowerCase().includes(modelsSearch.toLowerCase().trim()),
  );

  const totalEnabledInModal = modelsList.filter((m) => m.enabled).length;

  // Filtered Upstreams & Presets based on Search Query
  const query = searchQuery.toLowerCase().trim();

  // Helper to identify BandelBanget template upstreams
  const isBandelBanget = (u: UpstreamKeyItem) => {
    return (
      Boolean(u.followUpstream) ||
      u.id === "up_bandelbanget_follow" ||
      u.id === "up_bandelbanget_input" ||
      u.name.toLowerCase() === "bandelbanget"
    );
  };

  // Helper to identify OAuth preset upstreams (Antigravity, GitHub Copilot, OpenAI Codex)
  const isOAuthUpstream = (u: UpstreamKeyItem) => {
    const name = (u.name || "").toLowerCase();
    const url = (u.baseUrl || "").toLowerCase();
    const id = (u.id || "").toLowerCase();
    return (
      name.includes("copilot") ||
      url.includes("githubcopilot.com") ||
      id.includes("copilot") ||
      name.includes("antigravity") ||
      url.includes("cloudcode-pa.googleapis.com") ||
      id.includes("antigravity") ||
      name.includes("codex") ||
      url.includes("chatgpt.com/backend-api/codex") ||
      id.includes("codex")
    );
  };

  // Helper flags for active modal preset
  const isCurrentCopilotPreset =
    activePreset?.id === "github-copilot" ||
    alias.toLowerCase().includes("copilot") ||
    Boolean(baseUrl && baseUrl.includes("githubcopilot.com"));

  const isCurrentAntigravityPreset =
    activePreset?.id === "antigravity" ||
    alias.toLowerCase().includes("antigravity") ||
    Boolean(baseUrl && baseUrl.includes("cloudcode-pa.googleapis.com"));

  const isCurrentCodexPreset =
    activePreset?.id === "openai-codex" ||
    alias.toLowerCase().includes("codex") ||
    Boolean(baseUrl && baseUrl.includes("chatgpt.com/backend-api/codex"));

  // Matched Custom Upstreams (excluding BandelBanget and OAuth providers so they appear exclusively in Section 2 & 3)
  const filteredCustomUpstreams = useMemo(() => {
    return upstreams.filter((u) => {
      if (isBandelBanget(u) || isOAuthUpstream(u)) return false;
      if (!query) return true;
      return (
        u.name.toLowerCase().includes(query) ||
        u.provider.toLowerCase().includes(query) ||
        (u.baseUrl && u.baseUrl.toLowerCase().includes(query))
      );
    });
  }, [upstreams, query]);

  // Filtered Upstreams for Table View based on Search Query
  const filteredTableUpstreams = useMemo(() => {
    if (!query) return upstreams;
    return upstreams.filter(
      (u) =>
        u.name.toLowerCase().includes(query) ||
        u.provider.toLowerCase().includes(query) ||
        (u.baseUrl && u.baseUrl.toLowerCase().includes(query)),
    );
  }, [upstreams, query]);

  // Preset lookup helper
  const findUpstreamForPreset = (preset: ProviderPreset) => {
    return upstreams.find((u) => {
      if (preset.id === "bandelbanget-follow") {
        return Boolean(u.followUpstream) || u.id === "up_bandelbanget_follow";
      }
      if (preset.id === "bandelbanget-input") {
        return (
          !u.followUpstream &&
          (u.id === "up_bandelbanget_input" ||
            u.name.toLowerCase() === "bandelbanget" ||
            u.name.toLowerCase() === "bandelbanget (input key)")
        );
      }
      if (preset.domainMatch && u.baseUrl && u.baseUrl.toLowerCase().includes(preset.domainMatch)) {
        return true;
      }
      return u.name.toLowerCase().includes(preset.id);
    });
  };

  if (loading && upstreams.length === 0) {
    return (
      <div className="flex items-center justify-center py-24 text-fg-subtle">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ProviderHeader
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        viewMode={viewMode}
        setViewMode={setViewMode}
        openCreateModal={openCreateModal}
      />

      {viewMode === "grid" ? (
        <div className="space-y-8">
          <CustomProvidersSection
            filteredCustomUpstreams={filteredCustomUpstreams}
            openConnectionsModal={openConnectionsModal}
            openEditModal={openEditModal}
            handleDelete={handleDelete}
            expandedCardKeyIds={expandedCardKeyIds}
            setExpandedCardKeyIds={setExpandedCardKeyIds}
            handleDeleteKeyDirect={handleDeleteKeyDirect}
            openModelsModal={openModelsModal}
            handleTestConnection={handleTestConnection}
            testingId={testingId}
          />

          <PresetProvidersSection
            query={query}
            findUpstreamForPreset={findUpstreamForPreset}
            openConnectionsModal={openConnectionsModal}
            openCreateModal={openCreateModal}
            openModelsModal={openModelsModal}
            openPassThroughModal={openPassThroughModal}
            getPassThroughLinkedKeys={getPassThroughLinkedKeys}
          />
        </div>
      ) : (
        <UpstreamsTable
          filteredTableUpstreams={filteredTableUpstreams}
          isOAuthUpstream={isOAuthUpstream}
          openPassThroughModal={openPassThroughModal}
          openConnectionsModal={openConnectionsModal}
          handleToggleActive={handleToggleActive}
          handleTestConnection={handleTestConnection}
          testingId={testingId}
          openModelsModal={openModelsModal}
          openEditModal={openEditModal}
          handleDelete={handleDelete}
        />
      )}

      {/* Modal 1: Add OpenAI/Anthropic Compatible (Matching 9Router screenshot 3) */}

      {isModalOpen && (
        <ProviderFormModal
          activePreset={activePreset}
          editingUpstream={editingUpstream}
          isAccountMode={isAccountMode}
          provider={provider}
          isCurrentAntigravityPreset={isCurrentAntigravityPreset}
          isCurrentCodexPreset={isCurrentCodexPreset}
          isCurrentCopilotPreset={isCurrentCopilotPreset}
          modalError={modalError}
          alias={alias}
          setAlias={setAlias}
          prefix={prefix}
          setPrefix={setPrefix}
          apiType={apiType}
          setApiType={setApiType}
          baseUrl={baseUrl}
          setBaseUrl={setBaseUrl}
          formKeys={formKeys}
          roundRobin={roundRobin}
          setRoundRobin={setRoundRobin}
          isBulkPasteOpen={isBulkPasteOpen}
          setIsBulkPasteOpen={setIsBulkPasteOpen}
          bulkPasteText={bulkPasteText}
          setBulkPasteText={setBulkPasteText}
          checkingConnection={checkingConnection}
          checkStatus={checkStatus}
          saving={saving}
          onSave={handleSaveUpstream}
          onKeyNameChange={handleKeyNameChange}
          onKeyValChange={handleKeyValChange}
          onToggleKeyActive={handleToggleKeyActive}
          onToggleShowSecret={handleToggleShowSecret}
          onRemoveKey={handleRemoveKey}
          onAddKey={handleAddKey}
          onBulkPasteIntoForm={handleBulkPasteIntoForm}
          onCheckConnection={handleCheckConnectionInModal}
          onStartAntigravityOAuth={startAntigravityOAuth}
          onStartCodexOAuth={startCodexOAuth}
          onStartCopilotOAuth={startCopilotOAuth}
          onDeleteProvider={handleDelete}
          onClose={() => setIsModalOpen(false)}
        />
      )}

      {/* Modal 2: Dedicated Connections Manager (9Router style) */}

      {activeConnectionsUpstream && (
        <ConnectionsModal
          upstream={activeConnectionsUpstream}
          connectionsList={connectionsList}
          loadingConnections={loadingConnections}
          keyTestStatus={keyTestStatus}
          testingOneByOne={testingOneByOne}
          selectedConnKeyIds={selectedConnKeyIds}
          setSelectedConnKeyIds={setSelectedConnKeyIds}
          deletingBatch={deletingBatch}
          copiedKeyId={copiedKeyId}
          revealedKeyIds={revealedKeyIds}
          editingKeyId={editingKeyId}
          setEditingKeyId={setEditingKeyId}
          editingKeyName={editingKeyName}
          setEditingKeyName={setEditingKeyName}
          isAddingConnection={isAddingConnection}
          setIsAddingConnection={setIsAddingConnection}
          newConnName={newConnName}
          setNewConnName={setNewConnName}
          newConnKey={newConnKey}
          setNewConnKey={setNewConnKey}
          newConnActive={newConnActive}
          setNewConnActive={setNewConnActive}
          addingConnError={addingConnError}
          isMassImportOpen={isMassImportOpen}
          setIsMassImportOpen={setIsMassImportOpen}
          massImportText={massImportText}
          setMassImportText={setMassImportText}
          massImportPrefix={massImportPrefix}
          setMassImportPrefix={setMassImportPrefix}
          massImportActive={massImportActive}
          setMassImportActive={setMassImportActive}
          massImportSkipDuplicates={massImportSkipDuplicates}
          setMassImportSkipDuplicates={setMassImportSkipDuplicates}
          massImportLoading={massImportLoading}
          massImportError={massImportError}
          setMassImportError={setMassImportError}
          massImportSuccess={massImportSuccess}
          setMassImportSuccess={setMassImportSuccess}
          detectedKeysCount={detectedKeysCount}
          onMassImport={handleMassImportKeys}
          onSaveNewConnection={handleSaveNewConnection}
          onDeleteSelected={handleDeleteSelectedConnectionKeys}
          onTestAll={handleTestOneByOne}
          onTestKey={handleTestKeyInConnections}
          onToggleKey={handleToggleConnectionKey}
          onDeleteKey={handleDeleteConnectionKey}
          onSaveRenameKey={handleSaveRenameKey}
          onStartRenameKey={handleStartRenameKey}
          onToggleRevealKey={toggleRevealKey}
          onCopyKey={handleCopyKey}
          onToggleRoundRobin={handleToggleRoundRobinInConnections}
          onOpenModels={() => openModelsModal(activeConnectionsUpstream)}
          onStartCopilotOAuth={() => startCopilotOAuth(activeConnectionsUpstream)}
          onStartAntigravityOAuth={() => startAntigravityOAuth(activeConnectionsUpstream)}
          onStartCodexOAuth={() => startCodexOAuth(activeConnectionsUpstream)}
          onDeleteProvider={() => handleDelete(activeConnectionsUpstream.id)}
          onClose={() => setActiveConnectionsUpstream(null)}
        />
      )}

      {/* Modal 3: Manage & Toggle Models for Upstream */}

      {activeModelsUpstream && (
        <ModelsModal
          upstream={activeModelsUpstream}
          modelsList={modelsList}
          filteredModels={filteredModels}
          totalEnabledInModal={totalEnabledInModal}
          modelsSearch={modelsSearch}
          onModelsSearchChange={setModelsSearch}
          modelsError={modelsError}
          fetchingModels={fetchingModels}
          togglingModelId={togglingModelId}
          onFetchModels={handleFetchModels}
          onToggleAllModels={handleToggleAllModels}
          onToggleModel={handleToggleModel}
          onClose={() => setActiveModelsUpstream(null)}
        />
      )}

      {/* GitHub Copilot Device Code Flow Modal */}

      {/* Antigravity Google OAuth Flow Modal */}

      {/* OpenAI Codex OAuth Flow Modal */}

      {/* BandelBanget Pass-Through Information & Controls Modal */}
      {copilotModalOpen && (
        <CopilotModal
          deviceInfo={copilotDeviceInfo}
          loading={copilotLoading}
          checking={copilotChecking}
          status={copilotStatus}
          statusText={copilotStatusText}
          error={copilotError}
          copied={copilotCopied}
          onCopiedChange={setCopilotCopied}
          onRetry={() => startCopilotOAuth(copilotTargetUpstream)}
          onCheckNow={() => checkCopilotToken(true)}
          onClose={closeCopilotModal}
        />
      )}

      {antigravityModalOpen && (
        <AntigravityModal
          status={antigravityStatus}
          statusText={antigravityStatusText}
          error={antigravityError}
          authUrl={antigravityAuthUrl}
          loading={antigravityLoading}
          code={antigravityCode}
          onCodeChange={setAntigravityCode}
          onClearError={() => setAntigravityError("")}
          onExchangeCode={handleExchangeAntigravity}
          onStartOAuth={() => startAntigravityOAuth(antigravityTargetUpstream)}
          onClose={() => setAntigravityModalOpen(false)}
        />
      )}

      {codexModalOpen && (
        <CodexModal
          status={codexStatus}
          statusText={codexStatusText}
          error={codexError}
          authUrl={codexAuthUrl}
          localPort={codexLocalPort}
          loading={codexLoading}
          code={codexCode}
          onCodeChange={setCodexCode}
          onClearError={() => setCodexError("")}
          onExchangeCode={handleExchangeCodex}
          onStartOAuth={() => startCodexOAuth(codexTargetUpstream)}
          onClose={() => setCodexModalOpen(false)}
        />
      )}

      {passThroughModalOpen && (
        <PassThroughModal
          upstream={passThroughUpstream}
          loading={passThroughLoading}
          getLinkedKeys={getPassThroughLinkedKeys}
          onEnable={handleEnablePassThrough}
          onDisable={handleDisablePassThrough}
          onClose={() => setPassThroughModalOpen(false)}
        />
      )}
    </div>
  );
};

export default UpstreamKeysTab;
