import { LogOut, Shield } from "lucide-react";
import type React from "react";

interface MyAccountCardProps {
  currentPassword: string;
  onCurrentPasswordChange: (value: string) => void;
  newPassword: string;
  onNewPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  passwordBusy: boolean;
  onChangeOwnPassword: (e: React.FormEvent) => void;
  onLogoutAll: () => void;
}

export const MyAccountCard: React.FC<MyAccountCardProps> = ({
  currentPassword,
  onCurrentPasswordChange,
  newPassword,
  onNewPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  passwordBusy,
  onChangeOwnPassword,
  onLogoutAll,
}) => (
  <div className="skeuo-card p-6 space-y-4">
    <div className="flex items-center justify-between pb-2 border-b border-line">
      <div className="flex items-center space-x-2">
        <Shield className="w-5 h-5 text-success-fg" />
        <h3 className="text-sm font-semibold text-fg">My Account</h3>
      </div>
      <button
        type="button"
        onClick={onLogoutAll}
        className="skeuo-btn px-3 py-1.5 rounded-md text-[11px] flex items-center space-x-1.5 text-danger-fg"
      >
        <LogOut className="w-3.5 h-3.5" />
        <span>Sign out all devices</span>
      </button>
    </div>

    <form onSubmit={onChangeOwnPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
      <div>
        <label htmlFor="account-current-password" className="block font-medium text-fg-muted mb-1">
          Current Password
        </label>
        <input
          id="account-current-password"
          type="password"
          required
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => onCurrentPasswordChange(e.target.value)}
          className="w-full px-3 py-2 rounded-md skeuo-inset text-fg"
          placeholder="••••••••"
        />
      </div>
      <div>
        <label htmlFor="account-new-password" className="block font-medium text-fg-muted mb-1">
          New Password
        </label>
        <input
          id="account-new-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => onNewPasswordChange(e.target.value)}
          className="w-full px-3 py-2 rounded-md skeuo-inset text-fg"
          placeholder="min 8 characters"
        />
      </div>
      <div>
        <label htmlFor="account-confirm-password" className="block font-medium text-fg-muted mb-1">
          Confirm New Password
        </label>
        <input
          id="account-confirm-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => onConfirmPasswordChange(e.target.value)}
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
);
