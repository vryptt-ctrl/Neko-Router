import React, { useEffect, useState } from "react";
import {
  Users,
  Ticket,
  Copy,
  Check,
  Trash2,
  Shield,
  ShieldCheck,
  UserPlus,
  KeyRound,
  Power,
  AlertTriangle,
  CheckCircle2,
  LogOut,
} from "lucide-react";
import {
  apiRequest,
  type AuthUser,
  type InviteItem,
} from "../lib/api";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

interface AccessTabProps {
  currentUser: AuthUser;
}

const roleBadge = (role: string) =>
  role === "owner"
    ? "bg-warning-bg text-warning-fg border border-warning-border"
    : "bg-info-bg text-info-fg border border-info-border";

export const AccessTab: React.FC<AccessTabProps> = ({ currentUser }) => {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteRole, setInviteRole] = useState<"admin" | "owner">("admin");
  const [inviteHours, setInviteHours] = useState(48);
  const [createdCode, setCreatedCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const [status, setStatus] = useState<{ success: boolean; message: string } | null>(
    null
  );

  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);

  const flash = (success: boolean, message: string) => {
    setStatus({ success, message });
    setTimeout(() => setStatus(null), 4000);
  };

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [u, i] = await Promise.all([
        apiRequest<{ users: AuthUser[] }>("/api/users"),
        apiRequest<{ invites: InviteItem[] }>("/api/invites"),
      ]);
      setUsers(u.users || []);
      setInvites(i.invites || []);
    } catch (e: any) {
      if (!silent) flash(false, e.message || "Failed to load access data");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useAutoRefresh(() => loadAll(true), 30000);

  const createInvite = async () => {
    setInviteBusy(true);
    try {
      const res = await apiRequest<{ code: string }>("/api/invites", {
        method: "POST",
        body: JSON.stringify({ role: inviteRole, expiresInHours: inviteHours }),
      });
      setCreatedCode(res.code);
      setCopied(false);
      await loadAll();
    } catch (e: any) {
      flash(false, e.message || "Failed to create invite");
    } finally {
      setInviteBusy(false);
    }
  };

  const revokeInvite = async (id: string) => {
    try {
      await apiRequest(`/api/invites/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (e: any) {
      flash(false, e.message || "Failed to revoke invite");
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {}
  };

  const updateUser = async (
    id: string,
    patch: { role?: "owner" | "admin"; isActive?: boolean }
  ) => {
    try {
      await apiRequest(`/api/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await loadAll();
    } catch (e: any) {
      flash(false, e.message || "Failed to update user");
    }
  };

  const deleteUser = async (id: string, username: string) => {
    if (!confirm(`Delete user "${username}"? This cannot be undone.`)) return;
    try {
      await apiRequest(`/api/users/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (e: any) {
      flash(false, e.message || "Failed to delete user");
    }
  };

  const submitResetPassword = async (id: string) => {
    if (resetPassword.length < 8) {
      flash(false, "Password must be at least 8 characters");
      return;
    }
    try {
      await apiRequest(`/api/users/${id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      setResetTarget(null);
      setResetPassword("");
      flash(true, "Password reset successfully");
    } catch (e: any) {
      flash(false, e.message || "Failed to reset password");
    }
  };

  const changeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      flash(false, "New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      flash(false, "New password and confirmation do not match");
      return;
    }

    setPasswordBusy(true);
    try {
      await apiRequest("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      flash(true, "Password updated successfully");
    } catch (e: any) {
      flash(false, e.message || "Failed to update password");
    } finally {
      setPasswordBusy(false);
    }
  };

  const logoutAll = async () => {
    if (!confirm("Sign out from every device? You will need to log in again.")) return;
    try {
      await apiRequest("/api/auth/logout-all", { method: "POST" });
      window.location.href = "/";
    } catch (e: any) {
      flash(false, e.message || "Failed to sign out");
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="text-lg font-bold tracking-tight text-fg">
          Users & Invites
        </h1>
        <p className="text-xs text-fg-subtle">
          Manage dashboard accounts and one-time invite codes.
        </p>
      </div>

      {status && (
        <div
          className={`p-3 rounded-md text-xs flex items-center space-x-2 ${ status.success ? "bg-success-bg border border-success-border text-success-fg" : "bg-danger-bg border border-danger-border text-danger-fg" }`}
        >
          {status.success ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{status.message}</span>
        </div>
      )}

      {/* Invite creation */}
      <div className="skeuo-card p-6 space-y-4">
        <div className="flex items-center space-x-2 pb-2 border-b border-line">
          <UserPlus className="w-5 h-5 text-success-fg" />
          <h3 className="text-sm font-semibold text-fg">
            Create Invite Code
          </h3>
        </div>

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="block font-medium text-fg-muted mb-1">
              Role granted
            </label>
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as "admin" | "owner")}
              className="px-3 py-2 rounded-md skeuo-inset text-fg"
            >
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-fg-muted mb-1">
              Expires in (hours)
            </label>
            <input
              type="number"
              min={1}
              max={720}
              value={inviteHours}
              onChange={(e) => setInviteHours(Number(e.target.value) || 48)}
              className="w-28 px-3 py-2 rounded-md skeuo-inset text-fg"
            />
          </div>
          <button
            onClick={createInvite}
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
                onClick={() => copyCode(createdCode)}
                className="skeuo-btn p-2 rounded-md shrink-0"
                title="Copy invite code"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-success-fg" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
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

      {/* Users */}
      <div className="skeuo-card p-6 space-y-4">
        <div className="flex items-center space-x-2 pb-2 border-b border-line">
          <Users className="w-5 h-5 text-info-fg" />
          <h3 className="text-sm font-semibold text-fg">
            Dashboard Users
          </h3>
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
                className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${ u.isActive ? "bg-success-bg text-success-fg border border-success-border" : "bg-surface-4 text-fg-muted border border-line-strong" }`}
              >
                {u.isActive ? "active" : "disabled"}
              </span>

              {u.id !== currentUser.id && (
                <>
                  <select
                    value={u.role}
                    onChange={(e) =>
                      updateUser(u.id, {
                        role: e.target.value as "owner" | "admin",
                      })
                    }
                    className="px-2 py-1 rounded skeuo-inset text-[11px]"
                  >
                    <option value="admin">Admin</option>
                    <option value="owner">Owner</option>
                  </select>

                  <button
                    onClick={() => updateUser(u.id, { isActive: !u.isActive })}
                    className="skeuo-btn p-1.5 rounded-md"
                    title={u.isActive ? "Disable user" : "Enable user"}
                  >
                    <Power
                      className={`w-3.5 h-3.5 ${u.isActive ? "text-success-fg" : "text-fg-subtle"}`}
                    />
                  </button>

                  <button
                    onClick={() => {
                      setResetTarget(resetTarget === u.id ? null : u.id);
                      setResetPassword("");
                    }}
                    className="skeuo-btn p-1.5 rounded-md"
                    title="Reset password"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                  </button>

                  <button
                    onClick={() => deleteUser(u.id, u.username)}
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
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="New password (min 8)"
                    className="flex-1 px-3 py-1.5 rounded-md skeuo-inset text-fg"
                  />
                  <button
                    onClick={() => submitResetPassword(u.id)}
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

      {/* Invites list */}
      <div className="skeuo-card p-6 space-y-4">
        <div className="flex items-center space-x-2 pb-2 border-b border-line">
          <Ticket className="w-5 h-5 text-warning-fg" />
          <h3 className="text-sm font-semibold text-fg">
            Invite History
          </h3>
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
                  <div className="font-mono text-[11px] text-fg-muted truncate">
                    {inv.id}
                  </div>
                  <div className="text-[10px] text-fg-subtle">
                    Created by {inv.createdByName || "unknown"} ·{" "}
                    {new Date(inv.createdAt).toLocaleString()}
                  </div>
                </div>
                <span className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${roleBadge(inv.role)}`}>
                  {inv.role}
                </span>
                <span
                  className={`text-[9px] px-2 py-0.5 rounded font-bold uppercase ${ inv.status === "active" ? "bg-success-bg text-success-fg border border-success-border" : inv.status === "used" ? "bg-info-bg text-info-fg border border-info-border" : "bg-surface-4 text-fg-muted border border-line-strong" }`}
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
                    onClick={() => revokeInvite(inv.id)}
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

      {/* Own account */}
      <div className="skeuo-card p-6 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-line">
          <div className="flex items-center space-x-2">
            <Shield className="w-5 h-5 text-success-fg" />
            <h3 className="text-sm font-semibold text-fg">
              My Account
            </h3>
          </div>
          <button
            onClick={logoutAll}
            className="skeuo-btn px-3 py-1.5 rounded-md text-[11px] flex items-center space-x-1.5 text-danger-fg"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out all devices</span>
          </button>
        </div>

        <form onSubmit={changeOwnPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium text-fg-muted mb-1">
              Current Password
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg"
              placeholder="••••••••"
            />
          </div>
          <div>
            <label className="block font-medium text-fg-muted mb-1">
              New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg"
              placeholder="min 8 characters"
            />
          </div>
          <div>
            <label className="block font-medium text-fg-muted mb-1">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg"
              placeholder="••••••••"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={passwordBusy}
              className="px-4 py-2 rounded-md skeuo-btn-primary font-semibold disabled:opacity-50"
            >
              {passwordBusy ? "Updating..." : "Update My Password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
