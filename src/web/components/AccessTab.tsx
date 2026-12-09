import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { type AuthUser, apiRequest, type InviteItem } from "../lib/api";
import { InviteCard } from "./access/InviteCard";
import { InvitesHistoryCard } from "./access/InvitesHistoryCard";
import { MyAccountCard } from "./access/MyAccountCard";
import { AccessStatusBanner } from "./access/StatusBanner";
import { UsersCard } from "./access/UsersCard";
import { useConfirm } from "./ui/ConfirmDialog";

interface AccessTabProps {
  currentUser: AuthUser;
}
export const AccessTab: React.FC<AccessTabProps> = ({ currentUser }) => {
  const askConfirm = useConfirm();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [_loading, setLoading] = useState(true);

  const [inviteRole, setInviteRole] = useState<"admin" | "owner">("admin");
  const [inviteHours, setInviteHours] = useState(48);
  const [createdCode, setCreatedCode] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);

  const [status, setStatus] = useState<{ success: boolean; message: string } | null>(null);

  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);

  const flash = useCallback((success: boolean, message: string) => {
    setStatus({ success, message });
    setTimeout(() => setStatus(null), 4000);
  }, []);

  const loadAll = useCallback(
    async (silent = false) => {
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
    },
    [flash],
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useAutoRefresh(() => loadAll(true), 30000);

  const createInvite = async () => {
    setInviteBusy(true);
    try {
      const res = await apiRequest<{ code: string }>("/api/invites", {
        method: "POST",
        body: JSON.stringify({ role: inviteRole, expiresInHours: inviteHours }),
      });
      setCreatedCode(res.code);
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

  const { copied: copiedCode, copy: copyCode } = useCopyToClipboard<"code">();

  const updateUser = async (
    id: string,
    patch: { role?: "owner" | "admin"; isActive?: boolean },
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
    const ok = await askConfirm({
      title: "Delete user?",
      message: `Delete user "${username}"? This cannot be undone.`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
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
    const ok = await askConfirm({
      title: "Sign out everywhere?",
      message: "Sign out from every device? You will need to log in again.",
      tone: "danger",
      confirmLabel: "Sign out",
    });
    if (!ok) return;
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
        <h1 className="text-lg font-bold tracking-tight text-fg">Users & Invites</h1>
        <p className="text-xs text-fg-subtle">
          Manage dashboard accounts and one-time invite codes.
        </p>
      </div>

      {status && <AccessStatusBanner status={status} />}

      <InviteCard
        inviteRole={inviteRole}
        onInviteRoleChange={setInviteRole}
        inviteHours={inviteHours}
        onInviteHoursChange={setInviteHours}
        inviteBusy={inviteBusy}
        onCreateInvite={createInvite}
        createdCode={createdCode}
        copied={Boolean(copiedCode)}
        onCopyCode={(code) => copyCode(code, "code")}
      />

      <UsersCard
        users={users}
        currentUser={currentUser}
        onUpdateUser={updateUser}
        onDeleteUser={deleteUser}
        resetTarget={resetTarget}
        onResetTargetChange={setResetTarget}
        resetPassword={resetPassword}
        onResetPasswordChange={setResetPassword}
        onSubmitResetPassword={submitResetPassword}
      />

      <InvitesHistoryCard invites={invites} onRevokeInvite={revokeInvite} />

      <MyAccountCard
        currentPassword={currentPassword}
        onCurrentPasswordChange={setCurrentPassword}
        newPassword={newPassword}
        onNewPasswordChange={setNewPassword}
        confirmPassword={confirmPassword}
        onConfirmPasswordChange={setConfirmPassword}
        passwordBusy={passwordBusy}
        onChangeOwnPassword={changeOwnPassword}
        onLogoutAll={logoutAll}
      />
    </div>
  );
};
