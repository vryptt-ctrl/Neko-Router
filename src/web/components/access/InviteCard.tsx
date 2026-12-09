import { Check, Copy, UserPlus } from "lucide-react";
import type React from "react";
import { Button, Card, Field, IconButton, Input, Select } from "../ui";

interface InviteCardProps {
  inviteRole: "admin" | "owner";
  onInviteRoleChange: (role: "admin" | "owner") => void;
  inviteHours: number;
  onInviteHoursChange: (hours: number) => void;
  inviteBusy: boolean;
  onCreateInvite: () => Promise<void> | void;
  createdCode: string;
  copied: boolean;
  onCopyCode: (code: string) => Promise<void> | void;
}

export const InviteCard: React.FC<InviteCardProps> = ({
  inviteRole,
  onInviteRoleChange,
  inviteHours,
  onInviteHoursChange,
  inviteBusy,
  onCreateInvite,
  createdCode,
  copied,
  onCopyCode,
}) => (
  <Card className="p-6 space-y-4">
    <div className="flex items-center space-x-2 pb-2 border-b border-line">
      <UserPlus className="w-5 h-5 text-success-fg" />
      <h3 className="text-sm font-semibold text-fg">Create Invite Code</h3>
    </div>

    <div className="flex flex-wrap items-end gap-3 text-xs">
      <Field label="Role granted" htmlFor="invite-role">
        <Select
          id="invite-role"
          value={inviteRole}
          onChange={(e) => onInviteRoleChange(e.target.value as "admin" | "owner")}
        >
          <option value="admin">Admin</option>
          <option value="owner">Owner</option>
        </Select>
      </Field>
      <Field label="Expires in (hours)" htmlFor="invite-hours">
        <Input
          id="invite-hours"
          type="number"
          min={1}
          max={720}
          value={inviteHours}
          onChange={(e) => onInviteHoursChange(Number(e.target.value) || 48)}
          className="w-28"
        />
      </Field>
      <Button
        variant="primary"
        onClick={onCreateInvite}
        disabled={inviteBusy}
        className="font-semibold"
      >
        {inviteBusy ? "Generating..." : "Generate Invite"}
      </Button>
    </div>

    {createdCode && (
      <div className="p-3 rounded-md bg-success-bg border border-success-border space-y-2">
        <p className="text-[11px] text-success-fg">
          Share this single-use code. It will not be shown again.
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 min-w-0 overflow-x-auto text-xs font-mono text-fg bg-scrim px-3 py-2 rounded">
            {createdCode}
          </code>
          <IconButton
            variant="secondary"
            size="sm"
            label="Copy invite code"
            onClick={() => onCopyCode(createdCode)}
            className="shrink-0"
            icon={
              copied ? <Check className="w-4 h-4 text-success-fg" /> : <Copy className="w-4 h-4" />
            }
          />
        </div>
        <p className="text-[10px] text-fg-subtle">
          Registration link:{" "}
          <span className="font-mono">
            {typeof window !== "undefined" ? window.location.origin : ""}
            /register?invite={createdCode}
          </span>
        </p>
      </div>
    )}
  </Card>
);
