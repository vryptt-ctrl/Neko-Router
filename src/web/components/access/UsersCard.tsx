import { KeyRound, Power, ShieldCheck, Trash2, Users } from "lucide-react";
import type React from "react";
import type { AuthUser } from "../../lib/api";
import { Badge, Button, Card, IconButton, Input, Select } from "../ui";
import { roleBadgeTone } from "./utils";

interface UsersCardProps {
  users: AuthUser[];
  currentUser: AuthUser;
  onUpdateUser: (
    id: string,
    patch: { role?: "owner" | "admin"; isActive?: boolean },
  ) => Promise<void> | void;
  onDeleteUser: (id: string, username: string) => Promise<void> | void;
  resetTarget: string | null;
  onResetTargetChange: (id: string | null) => void;
  resetPassword: string;
  onResetPasswordChange: (value: string) => void;
  onSubmitResetPassword: (id: string) => Promise<void> | void;
}

export const UsersCard: React.FC<UsersCardProps> = ({
  users,
  currentUser,
  onUpdateUser,
  onDeleteUser,
  resetTarget,
  onResetTargetChange,
  resetPassword,
  onResetPasswordChange,
  onSubmitResetPassword,
}) => (
  <Card className="p-6 space-y-4">
    <div className="flex items-center space-x-2 pb-2 border-b border-line">
      <Users className="w-5 h-5 text-info-fg" />
      <h3 className="text-sm font-semibold text-fg">Dashboard Users</h3>
    </div>

    <div className="space-y-2">
      {users.map((u) => (
        <div
          key={u.id}
          className="skeuo-card-subtle p-3 rounded-md flex flex-wrap items-center gap-3 text-xs"
        >
          <div className="flex items-center space-x-2 min-w-0 flex-1">
            <ShieldCheck className="w-4 h-4 text-fg-subtle shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold text-fg truncate">
                {u.username}
                {u.id === currentUser.id && (
                  <span className="ml-2 text-[10px] text-fg-subtle">(you)</span>
                )}
              </div>
              <div className="text-[10px] text-fg-subtle">
                {u.lastLoginAt
                  ? `Last login ${new Date(u.lastLoginAt).toLocaleString()}`
                  : "Never logged in"}
              </div>
            </div>
          </div>

          <Badge tone={roleBadgeTone(u.role)} className="uppercase">
            {u.role}
          </Badge>

          <Badge tone={u.isActive ? "success" : "neutral"} className="uppercase">
            {u.isActive ? "active" : "disabled"}
          </Badge>

          {u.id !== currentUser.id && (
            <>
              <Select
                value={u.role}
                onChange={(e) =>
                  onUpdateUser(u.id, {
                    role: e.target.value as "owner" | "admin",
                  })
                }
                className="w-auto px-2 text-[11px]"
              >
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </Select>

              <IconButton
                variant="secondary"
                size="sm"
                label={u.isActive ? "Disable user" : "Enable user"}
                onClick={() => onUpdateUser(u.id, { isActive: !u.isActive })}
                icon={
                  <Power
                    className={`w-3.5 h-3.5 ${u.isActive ? "text-success-fg" : "text-fg-subtle"}`}
                  />
                }
              />

              <IconButton
                variant="secondary"
                size="sm"
                label="Reset password"
                onClick={() => {
                  onResetTargetChange(resetTarget === u.id ? null : u.id);
                  onResetPasswordChange("");
                }}
                icon={<KeyRound className="w-3.5 h-3.5" />}
              />

              <IconButton
                variant="secondary"
                size="sm"
                label="Delete user"
                onClick={() => onDeleteUser(u.id, u.username)}
                className="text-danger-fg"
                icon={<Trash2 className="w-3.5 h-3.5" />}
              />
            </>
          )}

          {resetTarget === u.id && (
            <div className="w-full flex items-center gap-2 pt-2 border-t border-line">
              <Input
                type="password"
                value={resetPassword}
                onChange={(e) => onResetPasswordChange(e.target.value)}
                placeholder="New password (min 8)"
                className="min-w-0 flex-1"
              />
              <Button
                variant="primary"
                size="sm"
                onClick={() => onSubmitResetPassword(u.id)}
                className="font-semibold"
              >
                Save
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  </Card>
);
