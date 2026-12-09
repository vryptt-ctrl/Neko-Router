import { Ticket, Trash2 } from "lucide-react";
import type React from "react";
import type { InviteItem } from "../../lib/api";
import { Badge, Card, EmptyState, IconButton } from "../ui";
import { roleBadgeTone } from "./utils";

interface InvitesHistoryCardProps {
  invites: InviteItem[];
  onRevokeInvite: (id: string) => Promise<void> | void;
}

export const InvitesHistoryCard: React.FC<InvitesHistoryCardProps> = ({
  invites,
  onRevokeInvite,
}) => (
  <Card className="p-6 space-y-4">
    <div className="flex items-center space-x-2 pb-2 border-b border-line">
      <Ticket className="w-5 h-5 text-warning-fg" />
      <h3 className="text-sm font-semibold text-fg">Invite History</h3>
    </div>

    {invites.length === 0 ? (
      <EmptyState className="py-3" title="No invites yet." />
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
            <Badge tone={roleBadgeTone(inv.role)} className="uppercase">
              {inv.role}
            </Badge>
            <Badge
              tone={
                inv.status === "active" ? "success" : inv.status === "used" ? "info" : "neutral"
              }
              className="uppercase"
            >
              {inv.status}
            </Badge>
            <span className="text-[10px] text-fg-subtle">
              {inv.status === "used"
                ? `by ${inv.usedByName || "unknown"}`
                : inv.status === "active"
                  ? `expires ${new Date(inv.expiresAt).toLocaleString()}`
                  : "expired"}
            </span>
            {inv.status === "active" && (
              <IconButton
                variant="secondary"
                size="sm"
                label="Revoke invite"
                onClick={() => onRevokeInvite(inv.id)}
                className="text-danger-fg"
                icon={<Trash2 className="w-3.5 h-3.5" />}
              />
            )}
          </div>
        ))}
      </div>
    )}
  </Card>
);
