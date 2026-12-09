import { Check, Copy, UserPlus } from "lucide-react";
import type React from "react";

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
  <div className="skeuo-card p-6 space-y-4">
    <div className="flex items-center space-x-2 pb-2 border-b border-line">
      <UserPlus className="w-5 h-5 text-success-fg" />
      <h3 className="text-sm font-semibold text-fg">Create Invite Code</h3>
    </div>

    <div className="flex flex-wrap items-end gap-3 text-xs">
      <div>
        <label htmlFor="invite-role" className="block font-medium text-fg-muted mb-1">
          Role granted
        </label>
        <select
          id="invite-role"
          value={inviteRole}
          onChange={(e) => onInviteRoleChange(e.target.value as "admin" | "owner")}
          className="px-3 py-2 rounded-md skeuo-inset text-fg"
        >
          <option value="admin">Admin</option>
          <option value="owner">Owner</option>
        </select>
      </div>
      <div>
        <label htmlFor="invite-hours" className="block font-medium text-fg-muted mb-1">
          Expires in (hours)
        </label>
        <input
          id="invite-hours"
          type="number"
          min={1}
          max={720}
          value={inviteHours}
          onChange={(e) => onInviteHoursChange(Number(e.target.value) || 48)}
          className="w-28 px-3 py-2 rounded-md skeuo-inset text-fg"
        />
      </div>
      <button
        type="button"
        onClick={onCreateInvite}
        disabled={inviteBusy}
        className="px-4 py-2 rounded-md skeuo-btn-primary font-semibold disabled:opacity-50"
      >
        {inviteBusy ? "Generating..." : "Generate Invite"}
      </button>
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
          <button
            type="button"
            onClick={() => onCopyCode(createdCode)}
            className="skeuo-btn p-2 rounded-md shrink-0"
            title="Copy invite code"
          >
            {copied ? <Check className="w-4 h-4 text-success-fg" /> : <Copy className="w-4 h-4" />}
          </button>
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
  </div>
);
