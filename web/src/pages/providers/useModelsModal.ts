// State and handlers for the per-provider Models modal.

import { useState } from "react";
import { apiRequest, type UpstreamKeyItem, type UpstreamModelItem } from "../../lib/api";

export function useModelsModal(loadUpstreams: () => Promise<void>) {
  const [activeModelsUpstream, setActiveModelsUpstream] = useState<UpstreamKeyItem | null>(null);
  const [modelsList, setModelsList] = useState<UpstreamModelItem[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsSearch, setModelsSearch] = useState("");
  const [modelsError, setModelsError] = useState("");
  const [togglingModelId, setTogglingModelId] = useState<string | null>(null);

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

  return {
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
  };
}
