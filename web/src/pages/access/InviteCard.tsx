import { Check, Copy, UserPlus } from "lucide-react";
import type React from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Field,
  IconButton,
  Input,
  Select,
} from "../../components/ui";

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
  <Card>
    <CardHeader>
      <div className="flex items-center gap-2">
        <UserPlus className="h-4 w-4 text-fg-subtle" />
        <CardTitle>Create Invite Code</CardTitle>
      </div>
    </CardHeader>

    <CardBody className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Role granted" htmlFor="invite-role" className="w-36">
          <Select
            id="invite-role"
            value={inviteRole}
            onChange={(e) => onInviteRoleChange(e.target.value as "admin" | "owner")}
          >
            <option value="admin">Admin</option>
            <option value="owner">Owner</option>
          </Select>
        </Field>
        <Field label="Expires in (hours)" htmlFor="invite-hours" className="w-32">
          <Input
            id="invite-hours"
            type="number"
            min={1}
            max={720}
            value={inviteHours}
            onChange={(e) => onInviteHoursChange(Number(e.target.value) || 48)}
          />
        </Field>
        <Button variant="primary" onClick={onCreateInvite} disabled={inviteBusy}>
          {inviteBusy ? "Generating..." : "Generate Invite"}
        </Button>
      </div>

      {createdCode && (
        <div className="space-y-2 rounded-control border border-line bg-surface-2 p-3">
          <p className="text-micro text-fg-muted">
            Share this single-use code. It will not be shown again.
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-control border border-line-subtle bg-canvas px-3 py-2 font-mono text-micro text-fg">
              {createdCode}
            </code>
            <IconButton
              variant="secondary"
              size="sm"
              label="Copy invite code"
              onClick={() => onCopyCode(createdCode)}
              className="shrink-0"
              icon={
                copied ? (
                  <Check className="h-4 w-4 text-success-fg" />
                ) : (
                  <Copy className="h-4 w-4" />
                )
              }
            />
          </div>
          <p className="text-micro text-fg-subtle">
            Registration link:
            <span className="mt-0.5 block truncate font-mono text-fg-muted">
              {typeof window !== "undefined" ? window.location.origin : ""}
              /register?invite={createdCode}
            </span>
          </p>
        </div>
      )}
    </CardBody>
  </Card>
);
