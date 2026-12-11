import { LogOut, Shield } from "lucide-react";
import type React from "react";
import { Button, Card, CardBody, CardHeader, CardTitle, Field, Input } from "../../components/ui";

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
  <Card>
    <CardHeader>
      <div className="flex items-center gap-2">
        <Shield className="h-4 w-4 text-fg-subtle" />
        <CardTitle>My Account</CardTitle>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onLogoutAll}
        className="text-danger-fg hover:bg-danger-bg hover:text-danger-fg"
      >
        <LogOut className="h-3.5 w-3.5" />
        <span>Sign out all devices</span>
      </Button>
    </CardHeader>

    <CardBody>
      <form onSubmit={onChangeOwnPassword} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
          <Button type="submit" variant="primary" disabled={passwordBusy}>
            {passwordBusy ? "Updating..." : "Update My Password"}
          </Button>
        </div>
      </form>
    </CardBody>
  </Card>
);
