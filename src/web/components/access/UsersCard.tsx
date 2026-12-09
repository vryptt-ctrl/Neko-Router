import { KeyRound, Power, ShieldCheck, Trash2, Users } from "lucide-react";
import type React from "react";
import type { AuthUser } from "../../lib/api";
import { roleBadge } from "./utils";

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
  <div className="skeuo-card p-6 space-y-4">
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

          <span
            className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${roleBadge(u.role)}`}
          >
            {u.role}
          </span>

          <span
            className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${u.isActive ? "bg-success-bg text-success-fg border border-success-border" : "bg-surface-4 text-fg-muted border border-line-strong"}`}
          >
            {u.isActive ? "active" : "disabled"}
          </span>

          {u.id !== currentUser.id && (
            <>
              <select
                value={u.role}
                onChange={(e) =>
                  onUpdateUser(u.id, {
                    role: e.target.value as "owner" | "admin",
                  })
                }
                className="px-2 py-1 rounded skeuo-inset text-[11px]"
              >
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>

              <button
                type="button"
                onClick={() => onUpdateUser(u.id, { isActive: !u.isActive })}
                className="skeuo-btn p-1.5 rounded-md"
                title={u.isActive ? "Disable user" : "Enable user"}
              >
                <Power
                  className={`w-3.5 h-3.5 ${u.isActive ? "text-success-fg" : "text-fg-subtle"}`}
                />
              </button>

              <button
                type="button"
                onClick={() => {
                  onResetTargetChange(resetTarget === u.id ? null : u.id);
                  onResetPasswordChange("");
                }}
                className="skeuo-btn p-1.5 rounded-md"
                title="Reset password"
              >
                <KeyRound className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onDeleteUser(u.id, u.username)}
                className="skeuo-btn p-1.5 rounded-md text-danger-fg"
                title="Delete user"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {resetTarget === u.id && (
            <div className="w-full flex items-center gap-2 pt-2 border-t border-line">
              <input
                type="password"
                value={resetPassword}
                onChange={(e) => onResetPasswordChange(e.target.value)}
                placeholder="New password (min 8)"
                className="flex-1 px-3 py-1.5 rounded-md skeuo-inset text-fg"
              />
              <button
                type="button"
                onClick={() => onSubmitResetPassword(u.id)}
                className="px-3 py-1.5 rounded-md skeuo-btn-primary font-semibold"
              >
                Save
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  </div>
);
