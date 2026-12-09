import { LogOut, Shield } from "lucide-react";
import type React from "react";
import { Button, Card, Field, Input } from "../ui";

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
  <Card className="p-6 space-y-4">
    <div className="flex items-center justify-between pb-2 border-b border-line">
      <div className="flex items-center space-x-2">
        <Shield className="w-5 h-5 text-success-fg" />
        <h3 className="text-sm font-semibold text-fg">My Account</h3>
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={onLogoutAll}
        className="text-[11px] text-danger-fg"
      >
        <LogOut className="w-3.5 h-3.5" />
        <span>Sign out all devices</span>
      </Button>
    </div>

    <form onSubmit={onChangeOwnPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
      <Field label="Current Password" htmlFor="account-current-password">
        <Input
          id="account-current-password"
          type="password"
          required
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => onCurrentPasswordChange(e.target.value)}
          placeholder="••••••••"
        />
      </Field>
      <Field label="New Password" htmlFor="account-new-password">
        <Input
          id="account-new-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => onNewPasswordChange(e.target.value)}
          placeholder="min 8 characters"
        />
      </Field>
      <Field label="Confirm New Password" htmlFor="account-confirm-password">
        <Input
          id="account-confirm-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => onConfirmPasswordChange(e.target.value)}
          placeholder="••••••••"
        />
      </Field>
      <div className="sm:col-span-3">
        <Button type="submit" variant="primary" disabled={passwordBusy} className="font-semibold">
          {passwordBusy ? "Updating..." : "Update My Password"}
        </Button>
      </div>
    </form>
  </Card>
);
