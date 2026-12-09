import type React from "react";
import { useMemo, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { apiRequest, type UpstreamKeyEntryItem, type UpstreamKeyItem } from "../lib/api";
import { useConfirm } from "./ui/ConfirmDialog";
import { Skeleton } from "./ui/Skeleton";
import { useToast } from "./ui/Toast";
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
import {
  filterCustomUpstreams,
  filterTableUpstreams,
  findUpstreamForPreset as findUpstreamForPresetIn,
  getCurrentPresetFlags,
  getLinkedClientKeys,
  isOAuthUpstream,
} from "./upstreams/upstream-filters";
import { useModelsModal } from "./upstreams/useModelsModal";
import { useOAuthFlows } from "./upstreams/useOAuthFlows";

export const UpstreamKeysTab: React.FC = () => {
  const confirmDialog = useConfirm();
  const toast = useToast();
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

  // BandelBanget Pass-Through Modal State
  const [passThroughModalOpen, setPassThroughModalOpen] = useState(false);
  const [passThroughUpstream, setPassThroughUpstream] = useState<UpstreamKeyItem | null>(null);
  const [passThroughLoading, setPassThroughLoading] = useState(false);
  const [clientKeys, setClientKeys] = useState<any[]>([]);

  const getPassThroughLinkedKeys = (upstreamId?: string) =>
    getLinkedClientKeys(clientKeys, upstreamId);

  async function loadUpstreams(silent = false) {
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
  }

  const {
    activeModelsUpstream,
    setActiveModelsUpstream,
    modelsList,
    setModelsList,
    fetchingModels,
    modelsSearch,
    setModelsSearch,
    modelsError,
    togglingModelId,
    openModelsModal,
    handleFetchModels,
    handleToggleModel,
    handleToggleAllModels,
    filteredModels,
    totalEnabledInModal,
  } = useModelsModal(loadUpstreams);

  const anyModalOpen =
    isModalOpen ||
    Boolean(activePreset) ||
    Boolean(activeModelsUpstream) ||
    Boolean(activeConnectionsUpstream) ||
    passThroughModalOpen ||
    Boolean(editingKeyId);

  useAutoRefresh(() => loadUpstreams(true), 30000, !anyModalOpen);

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

  const {
    copilotModalOpen,
    copilotDeviceInfo,
    copilotLoading,
    copilotChecking,
    copilotStatus,
    copilotStatusText,
    copilotError,
    copilotCopied,
    setCopilotCopied,
    copilotTargetUpstream,
    closeCopilotModal,
    checkCopilotToken,
    startCopilotOAuth,
    antigravityModalOpen,
    setAntigravityModalOpen,
    antigravityAuthUrl,
    antigravityCode,
    setAntigravityCode,
    antigravityLoading,
    antigravityStatus,
    antigravityStatusText,
    antigravityError,
    setAntigravityError,
    antigravityTargetUpstream,
    startAntigravityOAuth,
    handleExchangeAntigravity,
    codexModalOpen,
    setCodexModalOpen,
    codexAuthUrl,
    codexCode,
    setCodexCode,
    codexLoading,
    codexStatus,
    codexStatusText,
    codexError,
    setCodexError,
    codexTargetUpstream,
    codexLocalPort,
    startCodexOAuth,
    handleExchangeCodex,
  } = useOAuthFlows({
    loadUpstreams,
    activeConnectionsUpstream,
    setActiveConnectionsUpstream,
    setConnectionsList,
    isModalOpen,
    setFormKeys,
    upstreams,
    openCreateModal,
  });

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
    const ok = await confirmDialog({
      title: "Delete provider?",
      message: `Are you sure you want to completely remove the provider ${name ? `"${name}"` : ""}? All its configured keys, models, and settings will be deleted.\n\n(Tip: If you only want to delete specific keys, click the "Keys" button instead).`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/upstreams/${id}`, { method: "DELETE" });
      await loadUpstreams();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteKeyDirect = async (upstreamId: string, keyId: string, keyName?: string) => {
    const ok = await confirmDialog({
      title: "Delete key?",
      message: `Are you sure you want to delete ${keyName ? `"${keyName}"` : "this key"}?`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/upstreams/${upstreamId}/keys/${keyId}`, {
        method: "DELETE",
      });
      await loadUpstreams();
    } catch (e: any) {
      toast.push(e.message || "Failed to delete key", "error");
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
      toast.push(e?.message || "Failed to enable Pass-Through", "error");
    } finally {
      setPassThroughLoading(false);
    }
  };

  const handleDisablePassThrough = async () => {
    if (!passThroughUpstream) return;
    const ok = await confirmDialog({
      title: "Disable Pass-Through?",
      message: "Are you sure you want to disable and remove this Pass-Through provider?",
      tone: "danger",
      confirmLabel: "Disable",
    });
    if (!ok) return;
    setPassThroughLoading(true);
    try {
      await apiRequest(`/api/upstreams/${passThroughUpstream.id}`, {
        method: "DELETE",
      });
      await loadUpstreams();
      setPassThroughUpstream(null);
      setPassThroughModalOpen(false);
    } catch (e: any) {
      toast.push(e?.message || "Failed to disable Pass-Through", "error");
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

    const ok = await confirmDialog({
      title: "Remove connection key?",
      message: `Are you sure you want to remove ${name ? `"${name}"` : "this connection key"}?`,
      tone: "danger",
      confirmLabel: "Remove",
    });
    if (!ok) return;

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
      toast.push(e.message || "Failed to delete connection key", "error");
      await loadUpstreams();
    }
  };

  const handleDeleteSelectedConnectionKeys = async () => {
    if (!activeConnectionsUpstream || selectedConnKeyIds.size === 0) return;
    const count = selectedConnKeyIds.size;
    const ok = await confirmDialog({
      title: `Delete ${count} selected key(s)?`,
      message: `Are you sure you want to delete ${count} selected key(s)?`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;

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
      toast.push(e.message || "Failed to delete selected keys", "error");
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

  const { copied: copiedKeyId, copy: copyKeyToClipboard } = useCopyToClipboard(1800);

  const handleCopyKey = (keyId: string, keyVal?: string) => {
    if (!keyVal) return;
    void copyKeyToClipboard(keyVal, keyId);
  };

  const toggleRevealKey = (keyId: string) => {
    setRevealedKeyIds((prev) => ({ ...prev, [keyId]: !prev[keyId] }));
  };

  const detectedKeysCount = useMemo(() => {
    if (!massImportText?.trim()) return 0;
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
  // Filtered Upstreams & Presets based on Search Query
  const query = searchQuery.toLowerCase().trim();

  // Helper flags for active modal preset
  const { isCurrentCopilotPreset, isCurrentAntigravityPreset, isCurrentCodexPreset } =
    getCurrentPresetFlags(activePreset, alias, baseUrl);

  // Matched Custom Upstreams (excluding BandelBanget and OAuth providers so they appear exclusively in Section 2 & 3)
  const filteredCustomUpstreams = useMemo(
    () => filterCustomUpstreams(upstreams, query),
    [upstreams, query],
  );

  // Filtered Upstreams for Table View based on Search Query
  const filteredTableUpstreams = useMemo(
    () => filterTableUpstreams(upstreams, query),
    [upstreams, query],
  );

  // Preset lookup helper
  const findUpstreamForPreset = (preset: ProviderPreset) =>
    findUpstreamForPresetIn(upstreams, preset);

  if (loading && upstreams.length === 0) {
    return (
      <div className="space-y-6" aria-busy="true">
        {/* Header bar: title, subtitle, search, view toggle, add buttons */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-3 w-96 max-w-full" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-8 w-36" />
          </div>
        </div>

        {/* Provider card grid sections */}
        <div className="space-y-8">
          {["custom-providers", "preset-providers"].map((section) => (
            <section key={section} className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-44" />
                  <Skeleton className="h-3 w-72 max-w-full" />
                </div>
                <Skeleton className="h-4 w-12" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {["one", "two", "three"].map((card) => (
                  <div
                    key={`${section}-${card}`}
                    className="p-4 rounded-xl skeuo-card flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center space-x-3">
                          <Skeleton className="h-10 w-10 rounded-lg shrink-0" />
                          <div className="space-y-1.5">
                            <Skeleton className="h-3.5 w-28" />
                            <Skeleton className="h-2.5 w-20" />
                          </div>
                        </div>
                        <Skeleton className="h-6 w-16" />
                      </div>
                      <Skeleton className="h-2.5 w-full" />
                      <Skeleton className="h-2.5 w-3/4" />
                    </div>
                    <div className="mt-4 pt-2.5 border-t border-line flex items-center justify-between">
                      <Skeleton className="h-5 w-24" />
                      <Skeleton className="h-5 w-16" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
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
