import { Ticket, Trash2 } from "lucide-react";
import type React from "react";
import {
  Badge,
  Card,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  IconButton,
  TableBody,
  TableHead,
  TableShell,
  Td,
  Th,
  Tr,
} from "../../components/ui";
import type { InviteItem } from "../../lib/api";
import { roleBadgeTone } from "./utils";

interface InvitesHistoryCardProps {
  invites: InviteItem[];
  onRevokeInvite: (id: string) => Promise<void> | void;
}

const STATUS_DOT: Record<InviteItem["status"], string> = {
  active: "bg-success-solid",
  used: "bg-info-solid",
  expired: "bg-fg-disabled",
};

const InviteStatus: React.FC<{ status: InviteItem["status"] }> = ({ status }) => (
  <span className="inline-flex items-center gap-1.5 text-meta capitalize text-fg-muted">
    <span className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[status])} />
    {status}
  </span>
);

const inviteDetail = (inv: InviteItem): string => {
  if (inv.status === "used") return `Used by ${inv.usedByName || "unknown"}`;
  if (inv.status === "active") return `Expires ${new Date(inv.expiresAt).toLocaleString()}`;
  return "Expired";
};

export const InvitesHistoryCard: React.FC<InvitesHistoryCardProps> = ({
  invites,
  onRevokeInvite,
}) => (
  <Card>
    <CardHeader>
      <div className="flex items-center gap-2">
        <Ticket className="h-4 w-4 text-fg-subtle" />
        <CardTitle>Invite History</CardTitle>
      </div>
      <span className="text-meta text-fg-subtle">
        {invites.length} {invites.length === 1 ? "code" : "codes"}
      </span>
    </CardHeader>

    {invites.length === 0 ? (
      <EmptyState title="No invites yet." description="Generated invite codes will appear here." />
    ) : (
      <TableShell>
        <TableHead>
          <tr>
            <Th>Code</Th>
            <Th>Role</Th>
            <Th>Status</Th>
            <Th>Detail</Th>
            <Th className="text-right">Actions</Th>
          </tr>
        </TableHead>
        <TableBody>
          {invites.map((inv) => (
            <Tr key={inv.id} className="group">
              <Td>
                <div className="max-w-[220px]">
                  <div className="truncate font-mono text-micro text-fg-muted" title={inv.id}>
                    {inv.id}
                  </div>
                  <div className="truncate text-micro text-fg-subtle">
                    Created by {inv.createdByName || "unknown"} ·{" "}
                    {new Date(inv.createdAt).toLocaleString()}
                  </div>
                </div>
              </Td>
              <Td>
                <Badge tone={roleBadgeTone(inv.role)} className="uppercase tracking-wider">
                  {inv.role}
                </Badge>
              </Td>
              <Td>
                <InviteStatus status={inv.status} />
              </Td>
              <Td>
                <span className="text-meta text-fg-subtle">{inviteDetail(inv)}</span>
              </Td>
              <Td className="text-right">
                {inv.status === "active" && (
                  <IconButton
                    variant="secondary"
                    size="sm"
                    label="Revoke invite"
                    onClick={() => onRevokeInvite(inv.id)}
                    className="text-danger-fg opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                  />
                )}
              </Td>
            </Tr>
          ))}
        </TableBody>
      </TableShell>
    )}
  </Card>
);
