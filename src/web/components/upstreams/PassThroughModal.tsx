import { Radio } from "lucide-react";
import type React from "react";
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
  <div
    className="fixed inset-0 z-50 bg-scrim backdrop-blur-xs flex items-center justify-center p-4"
    onClick={onClose}
    onKeyDown={(e) => {
      if (e.key === "Escape") onClose();
    }}
    role="dialog"
    aria-modal="true"
    tabIndex={-1}
  >
    <div
      className="skeuo-modal rounded-lg max-w-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      role="document"
    >
      {/* macOS Dot Header */}
      <div className="flex items-center justify-between pb-3 border-b border-line">
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              onClick={onClose}
              className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
              title="Close"
            />
            <span className="w-3 h-3 rounded-full bg-warning-solid inline-block" />
            <span className="w-3 h-3 rounded-full bg-success-solid inline-block" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-bold text-fg">BandelBanget</h3>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-brand-subtle text-brand-300 font-bold border border-brand-500">
                Follow Upstream
              </span>
            </div>
            <p className="text-[11px] text-fg-subtle">Zero-Key Transparent Forwarding Proxy</p>
          </div>
        </div>
      </div>

      {/* Explanatory Info Card */}
      {(() => {
        const modalLinkedKeys = upstream ? getLinkedKeys(upstream.id) : [];
        const isActive = modalLinkedKeys.length > 0;

        if (isActive) {
          return (
            <div className="p-4 rounded-xl bg-brand-subtle border border-brand-500 text-xs space-y-2">
              <div className="flex items-center space-x-2 text-brand-300 font-bold">
                <Radio className="w-4 h-4 text-brand-300 animate-pulse" />
                <span>
                  Direct Pass-Through Active ({modalLinkedKeys.length} Secret Key
                  {modalLinkedKeys.length > 1 ? "s" : ""} Linked)
                </span>
              </div>
              <p className="text-fg-muted text-[11px] leading-relaxed">
                Requests to BandelBanget models are forwarded transparently using client-supplied
                credentials (pass-through). Model validation is 100% bypassed to follow upstream
                directly. <strong>Neko-Router does not require, store, or rotate API keys</strong>{" "}
                for this mode.
              </p>
            </div>
          );
        }

        if (upstream) {
          return (
            <div className="p-4 rounded-xl bg-surface-2 border border-line text-xs space-y-2">
              <div className="flex items-center space-x-2 text-success-fg font-bold">
                <span className="w-2 h-2 rounded-full bg-success-solid" />
                <span>Pass-Through Ready</span>
              </div>
              <p className="text-fg-subtle text-[11px] leading-relaxed">
                Provider is enabled. It is considered actively routed once configured in{" "}
                <strong>Create AI Proxy Secret Key</strong> (Endpoint & Keys menu) by enabling
                BandelBanget [Pass-Through].
              </p>
            </div>
          );
        }

        return (
          <div className="p-4 rounded-xl bg-surface-2 border border-line text-xs space-y-2">
            <div className="flex items-center space-x-2 text-fg-subtle font-bold">
              <span className="w-2 h-2 rounded-full bg-surface-4" />
              <span>Pass-Through Not Configured</span>
            </div>
            <p className="text-fg-subtle text-[11px] leading-relaxed">
              Click <strong>Enable Pass-Through</strong> below to add BandelBanget. No API keys or
              secret strings are required. Model filtering is bypassed to follow upstream directly.
            </p>
          </div>
        );
      })()}

      {/* Configuration Details Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-surface-2 border border-line space-y-1">
          <span className="text-[10px] font-bold text-fg-subtle uppercase tracking-wider block">
            Target Endpoint
          </span>
          <span className="font-mono text-fg truncate block font-semibold text-[11px]">
            {upstream?.baseUrl || "https://bandelbanget.xyz/v1"}
          </span>
        </div>

        <div className="p-3 rounded-lg bg-surface-2 border border-line space-y-1">
          <span className="text-[10px] font-bold text-fg-subtle uppercase tracking-wider block">
            Auth Mode
          </span>
          <span className="text-success-fg font-semibold text-[11px] flex items-center space-x-1">
            <span className="w-1.5 h-1.5 rounded-full bg-success-solid mr-1 animate-pulse" />
            <span>Client-supplied Token (Zero Keys)</span>
          </span>
        </div>
      </div>

      {/* Footer with Actions */}
      <div className="flex items-center justify-between pt-3 border-t border-line">
        {upstream ? (
          <button
            type="button"
            onClick={onDisable}
            disabled={loading}
            className="px-3 py-1.5 rounded-md text-xs font-semibold text-danger-fg hover:text-danger-fg hover:bg-danger-bg transition-colors cursor-pointer"
          >
            {loading ? "Removing..." : "Remove Pass-Through"}
          </button>
        ) : (
          <button
            type="button"
            onClick={onEnable}
            disabled={loading}
            className="skeuo-btn-primary px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer text-fg-inverse bg-success-solid hover:bg-success-solid"
          >
            {loading ? "Enabling..." : "Enable Pass-Through"}
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="skeuo-btn px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer ml-auto"
        >
          Close
        </button>
      </div>
    </div>
  </div>
);
