import { AlertTriangle, Check, Plus, Tag, Trash2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  IconButton,
  Input,
  Toggle,
  useConfirm,
} from "../../components/ui";
import { apiRequest, type ModelAliasItem, type RouterModelItem } from "../../lib/api";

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
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-2">
          <Tag className="h-4 w-4 shrink-0 text-fg-subtle" />
          <CardTitle>Model Aliases</CardTitle>
        </div>
        <span className="font-mono text-micro text-fg-subtle">{aliases.length}</span>
      </CardHeader>

      <CardBody className="space-y-4">
        <p className="max-w-prose text-meta text-fg-subtle">
          Public names that resolve to a real model before routing. Aliases replace the original
          entry in <code className="font-mono">/v1/models</code>.
        </p>

        {(error || success) && (
          <div
            className={`flex items-center gap-2 rounded-control border px-3 py-2 text-meta ${
              error
                ? "border-danger-border bg-danger-bg text-danger-fg"
                : "border-success-border bg-success-bg text-success-fg"
            }`}
          >
            {error ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{error || success}</span>
          </div>
        )}

        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <Field label="Alias" htmlFor="model-alias-name" className="md:col-span-3">
            <Input
              id="model-alias-name"
              type="text"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="fast-chat"
              required
              className="font-mono"
            />
          </Field>
          <Field label="Target model" htmlFor="model-alias-target" className="md:col-span-4">
            <Input
              id="model-alias-target"
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="provider/model-id"
              required
              list="model-alias-targets"
              className="font-mono"
            />
          </Field>
          <Field label="Description" htmlFor="model-alias-description" className="md:col-span-3">
            <Input
              id="model-alias-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional"
            />
          </Field>
          <div className="flex items-end md:col-span-2">
            <Button type="submit" variant="primary" disabled={busy} className="w-full">
              <Plus className="h-3.5 w-3.5" />
              <span>{busy ? "Saving…" : "Add alias"}</span>
            </Button>
          </div>
        </form>

        <datalist id="model-alias-targets">
          {models.map((m) => (
            <option key={m.id} value={m.id} />
          ))}
        </datalist>

        {aliases.length === 0 ? (
          <EmptyState
            className="py-4"
            title="No aliases yet"
            description="Create one to expose a friendlier model name to clients."
          />
        ) : (
          <div className="overflow-hidden rounded-control border border-line">
            <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-3 border-b border-line bg-surface-2 px-3 py-2 text-micro uppercase tracking-wider text-fg-subtle sm:grid">
              <span>Alias</span>
              <span>Target</span>
              <span>Description</span>
              <span className="text-right">Actions</span>
            </div>
            <div className="divide-y divide-line-subtle">
              {aliases.map((row) => (
                <div
                  key={row.alias}
                  className="grid grid-cols-1 items-center gap-2 px-3 py-2.5 text-meta sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:gap-3"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <code
                      className="truncate font-mono text-micro font-semibold text-fg"
                      title={row.alias}
                    >
                      {row.alias}
                    </code>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 text-micro ${
                        row.enabled ? "text-success-fg" : "text-fg-subtle"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          row.enabled ? "bg-success-solid" : "bg-surface-4"
                        }`}
                      />
                      {row.enabled ? "enabled" : "off"}
                    </span>
                  </div>
                  <code className="truncate font-mono text-micro text-fg-muted" title={row.target}>
                    {row.target}
                  </code>
                  <span className="truncate text-micro text-fg-subtle">
                    {row.description || "—"}
                  </span>
                  <div className="flex items-center justify-end gap-2">
                    <Toggle
                      checked={Boolean(row.enabled)}
                      onChange={() => handleToggle(row)}
                      label={row.enabled ? "Disable alias" : "Enable alias"}
                    />
                    <span className="h-5 w-px bg-line" aria-hidden="true" />
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label="Delete alias"
                      onClick={() => handleDelete(row)}
                      className="text-fg-subtle hover:bg-danger-bg hover:text-danger-fg"
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
};
