import { AlertTriangle, Check, Plus, Tag, Trash2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { apiRequest, type ModelAliasItem, type RouterModelItem } from "../../lib/api";
import { Badge, Button, Card, EmptyState, IconButton, Input, Toggle, useConfirm } from "../ui";

interface ModelAliasesCardProps {
  models: RouterModelItem[];
}

export const ModelAliasesCard: React.FC<ModelAliasesCardProps> = ({ models }) => {
  const askConfirm = useConfirm();
  const [aliases, setAliases] = useState<ModelAliasItem[]>([]);
  const [alias, setAlias] = useState("");
  const [target, setTarget] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ aliases: ModelAliasItem[] }>("/api/model-aliases");
      setAliases(res.aliases || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load model aliases");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (message: string, ok = true) => {
    if (ok) {
      setSuccess(message);
      setError("");
    } else {
      setError(message);
      setSuccess("");
    }
    setTimeout(() => {
      setSuccess("");
      setError("");
    }, 4000);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest("/api/model-aliases", {
        method: "POST",
        body: JSON.stringify({
          alias: alias.trim(),
          target: target.trim(),
          description: description.trim() || undefined,
        }),
      });
      setAlias("");
      setTarget("");
      setDescription("");
      flash("Alias created");
      await load();
    } catch (err: any) {
      flash(err?.message || "Failed to create alias", false);
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (row: ModelAliasItem) => {
    try {
      await apiRequest(`/api/model-aliases/${encodeURIComponent(row.alias)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !row.enabled }),
      });
      await load();
    } catch (err: any) {
      flash(err?.message || "Failed to update alias", false);
    }
  };

  const handleDelete = async (row: ModelAliasItem) => {
    const ok = await askConfirm({
      title: "Delete alias?",
      message: `Delete alias "${row.alias}"?`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/model-aliases/${encodeURIComponent(row.alias)}`, {
        method: "DELETE",
      });
      await load();
    } catch (err: any) {
      flash(err?.message || "Failed to delete alias", false);
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
            <Tag className="w-4 h-4 text-brand-400" />
            <span>Model Aliases</span>
            <Badge>{aliases.length}</Badge>
          </h3>
          <p className="text-[11px] text-fg-subtle mt-0.5">
            Public names that resolve to a real model before routing. Aliases replace the original
            entry in <code className="font-mono">/v1/models</code>.
          </p>
        </div>
      </div>

      {(error || success) && (
        <div
          className={`p-2.5 rounded-md text-xs flex items-center space-x-2 border ${error ? "bg-danger-bg border-danger-border text-danger-fg" : "bg-success-bg border-success-border text-success-fg"}`}
        >
          {error ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Check className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{error || success}</span>
        </div>
      )}

      <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
        <Input
          type="text"
          value={alias}
          onChange={(e) => setAlias(e.target.value)}
          placeholder="Alias (e.g. fast-chat)"
          required
          className="md:col-span-3 font-mono"
        />
        <Input
          type="text"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="Target model id"
          required
          list="model-alias-targets"
          className="md:col-span-4 font-mono"
        />
        <Input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description (optional)"
          className="md:col-span-3"
        />
        <Button
          type="submit"
          variant="primary"
          disabled={busy}
          className="md:col-span-2 font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{busy ? "Saving..." : "Add Alias"}</span>
        </Button>
      </form>

      <datalist id="model-alias-targets">
        {models.map((m) => (
          <option key={m.id} value={m.id} />
        ))}
      </datalist>

      {aliases.length === 0 ? (
        <EmptyState
          className="py-3"
          title="No aliases yet"
          description="Create one to expose a friendlier model name to clients."
        />
      ) : (
        <div className="divide-y divide-line-subtle border border-line rounded-lg overflow-hidden">
          {aliases.map((row) => (
            <div key={row.alias} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <code className="font-mono font-semibold text-fg">{row.alias}</code>
              <span className="text-fg-subtle">→</span>
              <code className="font-mono text-fg-muted truncate max-w-[280px]">{row.target}</code>
              {row.description && (
                <span className="text-[10px] text-fg-subtle truncate max-w-[220px]">
                  {row.description}
                </span>
              )}
              <Badge tone={row.enabled ? "success" : "neutral"} className="uppercase">
                {row.enabled ? "enabled" : "off"}
              </Badge>
              <div className="ml-auto flex items-center space-x-1">
                <Toggle
                  checked={Boolean(row.enabled)}
                  onChange={() => handleToggle(row)}
                  label={row.enabled ? "Disable alias" : "Enable alias"}
                />
                <IconButton
                  variant="secondary"
                  size="sm"
                  label="Delete alias"
                  onClick={() => handleDelete(row)}
                  className="text-fg-subtle hover:text-danger-fg hover:bg-danger-bg"
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
