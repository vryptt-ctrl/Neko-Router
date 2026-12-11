import { Radio } from "lucide-react";
import type React from "react";
import { Badge, Button } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import type { UpstreamKeyItem } from "../../lib/api";

interface PassThroughModalProps {
  upstream: UpstreamKeyItem | null;
  loading: boolean;
  getLinkedKeys: (upstreamId: string) => unknown[];
  onEnable: () => Promise<void> | void;
  onDisable: () => Promise<void> | void;
  onClose: () => void;
}

export const PassThroughModal: React.FC<PassThroughModalProps> = ({
  upstream,
  loading,
  getLinkedKeys,
  onEnable,
  onDisable,
  onClose,
}) => (
  <Modal
    open={true}
    onClose={onClose}
    title={
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate">BandelBanget</span>
        <Badge tone="neutral" className="shrink-0">
          Follow upstream
        </Badge>
      </span>
    }
    maxWidth="max-w-lg"
    className="max-h-[92vh] space-y-4"
  >
    <p className="-mt-2 text-meta text-fg-subtle">Zero-key transparent forwarding proxy.</p>

    {(() => {
      const modalLinkedKeys = upstream ? getLinkedKeys(upstream.id) : [];
      const isActive = modalLinkedKeys.length > 0;

      if (isActive) {
        return (
          <div className="space-y-2 rounded-card border border-line bg-surface-1 p-4 text-meta">
            <div className="flex items-center gap-2 font-semibold text-fg">
              <Radio className="h-4 w-4 text-info-fg" />
              <span className="font-mono tabular-nums">
                Direct pass-through active ({modalLinkedKeys.length} secret key
                {modalLinkedKeys.length > 1 ? "s" : ""} linked)
              </span>
            </div>
            <p className="text-meta leading-relaxed text-fg-muted">
              Requests to BandelBanget models are forwarded transparently using client-supplied
              credentials (pass-through). Model validation is bypassed to follow upstream directly.{" "}
              <strong className="text-fg">
                Neko-Router does not require, store, or rotate API keys
              </strong>{" "}
              for this mode.
            </p>
          </div>
        );
      }

      if (upstream) {
        return (
          <div className="space-y-2 rounded-card border border-line bg-surface-1 p-4 text-meta">
            <div className="flex items-center gap-2 font-semibold text-fg">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success-solid" />
              <span>Pass-through ready</span>
            </div>
            <p className="text-meta leading-relaxed text-fg-subtle">
              Provider is enabled. It is considered actively routed once configured in{" "}
              <strong className="text-fg">Create AI Proxy Secret Key</strong> (Endpoint & Keys menu)
              by enabling BandelBanget [Pass-Through].
            </p>
          </div>
        );
      }

      return (
        <div className="space-y-2 rounded-card border border-line bg-surface-1 p-4 text-meta">
          <div className="flex items-center gap-2 font-semibold text-fg-muted">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-fg-disabled" />
            <span>Pass-through not configured</span>
          </div>
          <p className="text-meta leading-relaxed text-fg-subtle">
            Click <strong className="text-fg">Enable pass-through</strong> below to add
            BandelBanget. No API keys or secret strings are required. Model filtering is bypassed to
            follow upstream directly.
          </p>
        </div>
      );
    })()}

    <div className="grid grid-cols-1 gap-3 text-meta sm:grid-cols-2">
      <div className="space-y-1 rounded-card border border-line bg-surface-1 p-3">
        <span className="block text-micro font-medium uppercase tracking-wider text-fg-subtle">
          Target endpoint
        </span>
        <span
          className="block truncate font-mono text-micro font-medium text-fg"
          title={upstream?.baseUrl || "https://bandelbanget.xyz/v1"}
        >
          {upstream?.baseUrl || "https://bandelbanget.xyz/v1"}
        </span>
      </div>

      <div className="space-y-1 rounded-card border border-line bg-surface-1 p-3">
        <span className="block text-micro font-medium uppercase tracking-wider text-fg-subtle">
          Auth mode
        </span>
        <span className="flex items-center gap-1.5 text-micro font-medium text-success-fg">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success-solid" />
          <span>Client-supplied token (zero keys)</span>
        </span>
      </div>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
      {upstream ? (
        <Button
          type="button"
          variant="danger"
          onClick={onDisable}
          disabled={loading}
          className="border-danger-border"
        >
          {loading ? "Removing..." : "Remove pass-through"}
        </Button>
      ) : (
        <Button type="button" variant="primary" onClick={onEnable} disabled={loading}>
          {loading ? "Enabling..." : "Enable pass-through"}
        </Button>
      )}

      <Button type="button" variant="secondary" onClick={onClose}>
        Close
      </Button>
    </div>
  </Modal>
);
