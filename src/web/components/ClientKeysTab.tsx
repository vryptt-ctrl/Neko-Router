import type React from "react";
import { useEffect, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { type ApiKeyItem, apiRequest, type ClientKeyItem, type UpstreamKeyItem } from "../lib/api";
import { CreateRouterKeyModal } from "./client-keys/CreateRouterKeyModal";
import { CreateSecretKeyModal } from "./client-keys/CreateSecretKeyModal";
import { EditRouterKeyModal } from "./client-keys/EditRouterKeyModal";
import { EditSecretKeyModal } from "./client-keys/EditSecretKeyModal";
import { KeysHeader } from "./client-keys/KeysHeader";
import { ProviderPermissionsModal } from "./client-keys/ProviderPermissionsModal";
import { RotateRouterKeyModal } from "./client-keys/RotateRouterKeyModal";
import { RotateSecretKeyModal } from "./client-keys/RotateSecretKeyModal";
import { RouterKeysTable } from "./client-keys/RouterKeysTable";
import { SecretKeysTable } from "./client-keys/SecretKeysTable";
import { Card } from "./ui/Card";
import { useConfirm } from "./ui/ConfirmDialog";
import { Skeleton, SkeletonRows } from "./ui/Skeleton";
import { useToast } from "./ui/Toast";

export const ClientKeysTab: React.FC = () => {
  // Subtab navigation: "secret-keys" (AI Proxy) vs "router-keys" (Integration API)
  const [activeSubTab, setActiveSubTabState] = useState<"secret-keys" | "router-keys">(() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("subtab");
      if (param === "secret-keys" || param === "router-keys") return param;
      const saved = localStorage.getItem("neko_client_keys_subtab");
      if (saved === "secret-keys" || saved === "router-keys") return saved;
    }
    return "secret-keys";
  });

  const setActiveSubTab = (tab: "secret-keys" | "router-keys") => {
    setActiveSubTabState(tab);
    try {
      localStorage.setItem("neko_client_keys_subtab", tab);
    } catch {}
  };

  // Data state
  const [secretKeys, setSecretKeys] = useState<ClientKeyItem[]>([]);
  const [routerApiKeys, setRouterApiKeys] = useState<ApiKeyItem[]>([]);
  const [upstreams, setUpstreams] = useState<UpstreamKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSecretIds, setSelectedSecretIds] = useState<Set<string>>(new Set());
  const [selectedRouterKeyIds, setSelectedRouterKeyIds] = useState<Set<string>>(new Set());
  const [deletingSecretBatch, setDeletingSecretBatch] = useState(false);
  const [deletingRouterBatch, setDeletingRouterBatch] = useState(false);

  // Which modal is open. Each modal component owns its own form state.
  const [isSecretModalOpen, setIsSecretModalOpen] = useState(false);
  const [isApiKeyModalOpen, setIsApiKeyModalOpen] = useState(false);
  const [activePermKey, setActivePermKey] = useState<ClientKeyItem | null>(null);
  const [editingSecretKey, setEditingSecretKey] = useState<ClientKeyItem | null>(null);
  const [rotatingSecretKey, setRotatingSecretKey] = useState<ClientKeyItem | null>(null);
  const [editingApiKey, setEditingApiKey] = useState<ApiKeyItem | null>(null);
  const [rotatingApiKey, setRotatingApiKey] = useState<ApiKeyItem | null>(null);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [keysRes, routerKeysRes, upstreamsRes] = await Promise.all([
        apiRequest<{ keys: ClientKeyItem[] }>("/api/keys"),
        apiRequest<{ keys: ApiKeyItem[] }>("/api/router-keys"),
        apiRequest<{ upstreams: UpstreamKeyItem[] }>("/api/upstreams"),
      ]);
      setSecretKeys(keysRes.keys);
      setRouterApiKeys(routerKeysRes.keys);
      setUpstreams(upstreamsRes.upstreams);

      // Sync active permission key if modal is open
      if (activePermKey) {
        const found = keysRes.keys.find((k) => k.id === activePermKey.id);
        if (found) setActivePermKey(found);
      }
    } catch (e: any) {
      console.error("Failed to load keys data:", e);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: loadData depends on activePermKey; adding it would refetch whenever the permissions modal opens or closes, so this initial load stays mount-only.
  useEffect(() => {
    loadData();
  }, []);

  const anyModalOpen =
    isSecretModalOpen ||
    isApiKeyModalOpen ||
    Boolean(activePermKey) ||
    Boolean(editingSecretKey) ||
    Boolean(rotatingSecretKey) ||
    Boolean(editingApiKey) ||
    Boolean(rotatingApiKey);

  useAutoRefresh(() => loadData(true), 30000, !anyModalOpen);

  const { copied: copiedId, copy: copyToClipboard } = useCopyToClipboard();
  const confirmDialog = useConfirm();
  const toast = useToast();

  const handleToggleSecretKey = async (key: ClientKeyItem) => {
    try {
      await apiRequest(`/api/keys/${key.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !key.isActive }),
      });
      await loadData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleResetSecretQuota = async (id: string) => {
    const ok = await confirmDialog({
      title: "Reset token counter?",
      message: "Reset used token counter to 0 for this secret key?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/keys/${id}/reset-quota`, { method: "POST" });
      await loadData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteSecretKey = async (id: string) => {
    const ok = await confirmDialog({
      title: "Delete secret key?",
      message: "Are you sure you want to revoke and delete this secret key?",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/keys/${id}`, { method: "DELETE" });
      setSelectedSecretIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await loadData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteSelectedSecrets = async () => {
    if (selectedSecretIds.size === 0) return;
    const count = selectedSecretIds.size;
    const ok = await confirmDialog({
      title: "Delete selected secret keys?",
      message: `Are you sure you want to revoke and delete ${count} selected secret key(s)?`,
      tone: "danger",
    });
    if (!ok) return;
    setDeletingSecretBatch(true);
    try {
      await apiRequest("/api/keys/batch-delete", {
        method: "POST",
        body: JSON.stringify({ ids: Array.from(selectedSecretIds) }),
      });
      setSelectedSecretIds(new Set());
      await loadData();
    } catch (e: any) {
      toast.push(e.message || "Failed to delete selected secret keys", "error");
    } finally {
      setDeletingSecretBatch(false);
    }
  };

  const handleToggleApiKey = async (apiKey: ApiKeyItem) => {
    try {
      await apiRequest(`/api/router-keys/${apiKey.id}/toggle`, {
        method: "PATCH",
      });
      await loadData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteApiKey = async (id: string, name: string) => {
    const ok = await confirmDialog({
      title: "Delete router API key?",
      message: `Revoke and delete Router API Key "${name}"? Owned secret keys will remain but will be unassigned.`,
      tone: "danger",
    });
    if (!ok) {
      return;
    }
    try {
      await apiRequest(`/api/router-keys/${id}`, { method: "DELETE" });
      setSelectedRouterKeyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await loadData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteSelectedRouterKeys = async () => {
    if (selectedRouterKeyIds.size === 0) return;
    const count = selectedRouterKeyIds.size;
    const ok = await confirmDialog({
      title: "Delete selected router API keys?",
      message: `Are you sure you want to revoke and delete ${count} selected router API key(s)? Owned secret keys will remain but will be unassigned.`,
      tone: "danger",
    });
    if (!ok) {
      return;
    }
    setDeletingRouterBatch(true);
    try {
      await apiRequest("/api/router-keys/batch-delete", {
        method: "POST",
        body: JSON.stringify({ ids: Array.from(selectedRouterKeyIds) }),
      });
      setSelectedRouterKeyIds(new Set());
      await loadData();
    } catch (e: any) {
      toast.push(e.message || "Failed to delete selected router API keys", "error");
    } finally {
      setDeletingRouterBatch(false);
    }
  };

  if (loading && secretKeys.length === 0 && routerApiKeys.length === 0) {
    return (
      <div className="space-y-6" aria-busy="true">
        {/* Page header: title, description, actions and sub-tab switch */}
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <Skeleton className="h-6 w-44" />
              <Skeleton className="h-3 w-96 max-w-full" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-7 w-32" />
              <Skeleton className="h-7 w-32" />
            </div>
          </div>
          <Skeleton className="h-7 w-72 max-w-full" />
        </div>

        {/* Conceptual separation explainer card */}
        <Card className="p-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {["secret", "router"].map((slot) => (
              <div key={slot} className="flex items-start gap-3">
                <Skeleton className="h-8 w-8 shrink-0 rounded-control" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-2.5 w-full" />
                  <Skeleton className="h-2.5 w-2/3" />
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Key table: section header, toolbar, table header, rows */}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Card className="overflow-hidden">
            <div className="border-b border-line p-3">
              <Skeleton className="h-7 w-full max-w-sm" />
            </div>
            <div className="flex items-center gap-6 border-b border-line bg-surface-2 px-4 py-2.5">
              <Skeleton className="h-3 w-3 rounded" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="hidden h-3 w-32 md:block" />
              <Skeleton className="hidden h-3 w-16 md:block" />
              <Skeleton className="hidden h-3 w-14 lg:block" />
              <Skeleton className="hidden h-3 w-16 lg:block" />
            </div>
            <div className="p-4">
              <SkeletonRows rows={5} />
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <KeysHeader
        activeSubTab={activeSubTab}
        setActiveSubTab={setActiveSubTab}
        secretKeysCount={secretKeys.length}
        routerApiKeysCount={routerApiKeys.length}
        onCreateSecretKey={() => setIsSecretModalOpen(true)}
        onCreateRouterKey={() => setIsApiKeyModalOpen(true)}
      />

      {activeSubTab === "secret-keys" && (
        <SecretKeysTable
          secretKeys={secretKeys}
          selectedSecretIds={selectedSecretIds}
          setSelectedSecretIds={setSelectedSecretIds}
          copiedId={copiedId}
          copyToClipboard={copyToClipboard}
          upstreams={upstreams}
          handleToggleSecretKey={handleToggleSecretKey}
          setActivePermKey={setActivePermKey}
          openEditSecretModal={(k) => setEditingSecretKey(k)}
          openRotateSecretModal={(k) => setRotatingSecretKey(k)}
          handleResetSecretQuota={handleResetSecretQuota}
          handleDeleteSecretKey={handleDeleteSecretKey}
          openCreateSecretModal={() => setIsSecretModalOpen(true)}
          handleDeleteSelectedSecrets={handleDeleteSelectedSecrets}
          deletingSecretBatch={deletingSecretBatch}
        />
      )}

      {isSecretModalOpen && (
        <CreateSecretKeyModal
          routerApiKeys={routerApiKeys}
          upstreams={upstreams}
          onClose={() => setIsSecretModalOpen(false)}
          onCreated={loadData}
        />
      )}

      {activeSubTab === "router-keys" && (
        <RouterKeysTable
          routerApiKeys={routerApiKeys}
          selectedRouterKeyIds={selectedRouterKeyIds}
          setSelectedRouterKeyIds={setSelectedRouterKeyIds}
          copiedId={copiedId}
          copyToClipboard={copyToClipboard}
          handleToggleApiKey={handleToggleApiKey}
          openEditApiKeyModal={(ak) => setEditingApiKey(ak)}
          openRotateApiKeyModal={(ak) => setRotatingApiKey(ak)}
          handleDeleteApiKey={handleDeleteApiKey}
          openCreateApiKeyModal={() => setIsApiKeyModalOpen(true)}
          handleDeleteSelectedRouterKeys={handleDeleteSelectedRouterKeys}
          deletingRouterBatch={deletingRouterBatch}
        />
      )}

      {isSecretModalOpen && (
        <CreateSecretKeyModal
          routerApiKeys={routerApiKeys}
          upstreams={upstreams}
          onClose={() => setIsSecretModalOpen(false)}
          onCreated={loadData}
        />
      )}

      {isApiKeyModalOpen && (
        <CreateRouterKeyModal onClose={() => setIsApiKeyModalOpen(false)} onCreated={loadData} />
      )}

      {activePermKey && (
        <ProviderPermissionsModal
          clientKey={activePermKey}
          upstreams={upstreams}
          onClose={() => setActivePermKey(null)}
          onRefresh={loadData}
        />
      )}

      {editingSecretKey && (
        <EditSecretKeyModal
          clientKey={editingSecretKey}
          routerApiKeys={routerApiKeys}
          onClose={() => setEditingSecretKey(null)}
          onSaved={loadData}
        />
      )}

      {rotatingSecretKey && (
        <RotateSecretKeyModal
          clientKey={rotatingSecretKey}
          copiedId={copiedId}
          copyToClipboard={copyToClipboard}
          onClose={() => setRotatingSecretKey(null)}
          onRotated={loadData}
        />
      )}

      {editingApiKey && (
        <EditRouterKeyModal
          apiKey={editingApiKey}
          onClose={() => setEditingApiKey(null)}
          onSaved={loadData}
        />
      )}

      {rotatingApiKey && (
        <RotateRouterKeyModal
          apiKey={rotatingApiKey}
          copiedId={copiedId}
          copyToClipboard={copyToClipboard}
          onClose={() => setRotatingApiKey(null)}
          onRotated={loadData}
        />
      )}
    </div>
  );
};

export default ClientKeysTab;
