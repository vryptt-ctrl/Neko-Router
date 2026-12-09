import { Ticket, Trash2 } from "lucide-react";
import type React from "react";
import type { InviteItem } from "../../lib/api";
import { roleBadge } from "./utils";

interface InvitesHistoryCardProps {
  invites: InviteItem[];
  onRevokeInvite: (id: string) => Promise<void> | void;
}

export const InvitesHistoryCard: React.FC<InvitesHistoryCardProps> = ({
  invites,
  onRevokeInvite,
}) => (
  <div className="skeuo-card p-6 space-y-4">
    <div className="flex items-center space-x-2 pb-2 border-b border-line">
      <Ticket className="w-5 h-5 text-warning-fg" />
      <h3 className="text-sm font-semibold text-fg">Invite History</h3>
    </div>

    {invites.length === 0 ? (
      <p className="text-xs text-fg-subtle">No invites yet.</p>
    ) : (
      <div className="space-y-2">
        {invites.map((inv) => (
          <div
            key={inv.id}
            className="skeuo-card-subtle p-3 rounded-md flex flex-wrap items-center gap-3 text-xs"
          >
            <Ticket className="w-4 h-4 text-fg-subtle shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="font-mono text-[11px] text-fg-muted truncate">{inv.id}</div>
              <div className="text-[10px] text-fg-subtle">
                Created by {inv.createdByName || "unknown"} ·{" "}
                {new Date(inv.createdAt).toLocaleString()}
              </div>
            </div>
            <span
              className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${roleBadge(inv.role)}`}
            >
              {inv.role}
            </span>
            <span
              className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${inv.status === "active" ? "bg-success-bg text-success-fg border border-success-border" : inv.status === "used" ? "bg-info-bg text-info-fg border border-info-border" : "bg-surface-4 text-fg-muted border border-line-strong"}`}
            >
              {inv.status}
            </span>
            <span className="text-[10px] text-fg-subtle">
              {inv.status === "used"
                ? `by ${inv.usedByName || "unknown"}`
                : inv.status === "active"
                  ? `expires ${new Date(inv.expiresAt).toLocaleString()}`
                  : "expired"}
            </span>
            {inv.status === "active" && (
              <button
                type="button"
                onClick={() => onRevokeInvite(inv.id)}
                className="skeuo-btn p-1.5 rounded-md text-danger-fg"
                title="Revoke invite"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);
