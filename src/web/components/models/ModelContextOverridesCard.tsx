import { AlertTriangle, Check, Gauge, Plus, Trash2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { apiRequest, type ModelContextOverrideItem } from "../../lib/api";
import { Badge, Button, Card, EmptyState, IconButton, Input, useConfirm } from "../ui";
import { formatContext, formatTimeAgo } from "./format";

export const ModelContextOverridesCard: React.FC = () => {
  const askConfirm = useConfirm();
  const [rows, setRows] = useState<ModelContextOverrideItem[]>([]);
  const [pattern, setPattern] = useState("");
  const [contextWindow, setContextWindow] = useState("128000");
  const [maxOutput, setMaxOutput] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ overrides: ModelContextOverrideItem[] }>(
        "/api/model-context-overrides",
      );
      setRows(res.overrides || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load context overrides");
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest("/api/model-context-overrides", {
        method: "PUT",
        body: JSON.stringify({
          pattern: pattern.trim(),
          contextWindow: Number(contextWindow),
          ...(maxOutput.trim() ? { maxOutputTokens: Number(maxOutput) } : {}),
        }),
      });
      setPattern("");
      flash("Context override saved");
      await load();
    } catch (err: any) {
      flash(err?.message || "Failed to save context override", false);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (row: ModelContextOverrideItem) => {
    const ok = await askConfirm({
      title: "Delete override?",
      message: `Delete the context override for "${row.pattern}"?`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/model-context-overrides?pattern=${encodeURIComponent(row.pattern)}`, {
        method: "DELETE",
      });
      await load();
    } catch (err: any) {
      flash(err?.message || "Failed to delete context override", false);
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
            <Gauge className="w-4 h-4 text-brand-400" />
            <span>Context Limits</span>
            <Badge>{rows.length}</Badge>
          </h3>
          <p className="text-[11px] text-fg-subtle mt-0.5">
            Per-model overrides for the context window. Patterns are prefix matches on the model id
            (e.g. <code className="font-mono">gpt-4o</code> also matches{" "}
            <code className="font-mono">gpt-4o-mini</code>); the longest match wins.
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

      <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
        <Input
          type="text"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          placeholder="Pattern (e.g. gpt-4o)"
          required
          className="md:col-span-4 font-mono"
        />
        <Input
          type="number"
          min={1024}
          step={1024}
          value={contextWindow}
          onChange={(e) => setContextWindow(e.target.value)}
          placeholder="Context window"
          required
          className="md:col-span-3 font-mono"
        />
        <Input
          type="number"
          min={1}
          value={maxOutput}
          onChange={(e) => setMaxOutput(e.target.value)}
          placeholder="Max output (optional)"
          className="md:col-span-3 font-mono"
        />
        <Button
          type="submit"
          variant="primary"
          disabled={busy}
          className="md:col-span-2 font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{busy ? "Saving..." : "Save Override"}</span>
        </Button>
      </form>

      {rows.length === 0 ? (
        <EmptyState
          className="py-3"
          title="No context overrides"
          description="Add one when an upstream reports a wrong or missing context limit."
        />
      ) : (
        <div className="divide-y divide-line-subtle border border-line rounded-lg overflow-hidden">
          {rows.map((row) => (
            <div key={row.pattern} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <code className="font-mono font-semibold text-fg">{row.pattern}</code>
              <Badge tone="info">{formatContext(row.contextWindow)} ctx</Badge>
              {row.maxOutputTokens ? <Badge>{formatContext(row.maxOutputTokens)} out</Badge> : null}
              <span className="text-[10px] text-fg-subtle">
                updated {formatTimeAgo(row.updatedAt)}
              </span>
              <div className="ml-auto flex items-center space-x-1">
                <IconButton
                  variant="secondary"
                  size="sm"
                  label="Delete context override"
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
