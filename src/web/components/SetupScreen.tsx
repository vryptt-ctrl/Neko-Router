import { ArrowRight, CheckCircle2, KeyRound, Lock, ShieldAlert, UserRound } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../lib/api";

interface SetupScreenProps {
  onSetupSuccess: () => void;
  setupTokenRequired?: boolean;
}

export const SetupScreen: React.FC<SetupScreenProps> = ({ onSetupSuccess, setupTokenRequired }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);

  // Preserve the previous autoFocus behavior without the a11y-flagged attribute.
  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (username.trim().length < 3) {
      setError("Username must be at least 3 characters");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    if (password !== confirmPassword) {
      setError("Password and confirmation do not match");
      return;
    }

    if (setupTokenRequired && !setupToken.trim()) {
      setError("Setup token is required");
      return;
    }

    setLoading(true);
    try {
      await apiRequest("/api/auth/setup", {
        method: "POST",
        body: JSON.stringify({
          username: username.trim(),
          password,
          setupToken: setupTokenRequired ? setupToken.trim() : undefined,
        }),
      });
      onSetupSuccess();
    } catch (err: any) {
      setError(err.message || "Failed to create the owner account.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-md skeuo-card p-8">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-lg bg-warning-bg text-warning-fg mb-4 border border-warning-border shadow-[var(--highlight-top)]">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-fg">First Setup Required</h1>
          <p className="mt-2 text-sm text-fg-subtle">
            No accounts exist yet. Create the first owner account to secure this Neko-Router
            instance. Additional members can join later with an invite code.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs flex items-center space-x-2">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="setup-username"
              className="block text-xs font-medium text-fg-muted mb-1"
            >
              Owner Username
            </label>
            <div className="relative">
              <input
                id="setup-username"
                ref={usernameRef}
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="e.g. neko"
              />
              <UserRound className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          {setupTokenRequired && (
            <div>
              <label htmlFor="setup-token" className="block text-xs font-medium text-fg-muted mb-1">
                Setup Token
              </label>
              <div className="relative">
                <input
                  id="setup-token"
                  type="password"
                  required
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                  placeholder="Token from SETUP_TOKEN"
                />
                <KeyRound className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="setup-password"
              className="block text-xs font-medium text-fg-muted mb-1"
            >
              Owner Password (min 8 characters)
            </label>
            <div className="relative">
              <input
                id="setup-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="••••••••"
              />
              <Lock className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label
              htmlFor="setup-confirm-password"
              className="block text-xs font-medium text-fg-muted mb-1"
            >
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="setup-confirm-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="••••••••"
              />
              <CheckCircle2 className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-6 py-2.5 px-4 rounded-md skeuo-btn-primary font-medium text-sm flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            <span>{loading ? "Securing Router..." : "Create Owner & Launch Gateway"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 text-center text-xs text-fg-subtle">
          Passwords are hashed with bcrypt on the local Bun runtime.
        </div>
      </div>
    </div>
  );
};
