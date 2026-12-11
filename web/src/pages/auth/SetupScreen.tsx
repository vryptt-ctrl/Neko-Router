import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../../lib/api";

interface SetupScreenProps {
  onSetupSuccess: () => void;
  setupTokenRequired?: boolean;
}

const AUTH_INPUT =
  "h-10 w-full rounded-control border border-line-input bg-canvas px-3 pl-9 text-body-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-ring focus:ring-2 focus:ring-ring/30";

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
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <section className="w-full max-w-sm rounded-card border border-line bg-surface-1 p-6 sm:p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-control border border-line bg-surface-2 text-fg-muted">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="text-page font-semibold tracking-tight text-fg">First Setup Required</h1>
          <p className="mt-1 text-meta text-fg-subtle">
            No accounts exist yet. Create the first owner account to secure this Neko-Router
            instance. Additional members can join later with an invite code.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-control border border-danger-border/60 bg-danger-bg/40 px-3 py-2 text-meta text-danger-fg"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="setup-username"
              className="mb-1 block text-micro font-medium text-fg-muted"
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
                className={AUTH_INPUT}
                placeholder="e.g. neko"
              />
              <UserRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          {setupTokenRequired && (
            <div>
              <label
                htmlFor="setup-token"
                className="mb-1 block text-micro font-medium text-fg-muted"
              >
                Setup Token
              </label>
              <div className="relative">
                <input
                  id="setup-token"
                  type="password"
                  required
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  className={AUTH_INPUT}
                  placeholder="Token from SETUP_TOKEN"
                />
                <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="setup-password"
              className="mb-1 block text-micro font-medium text-fg-muted"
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
                className={AUTH_INPUT}
                placeholder="••••••••"
              />
              <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          <div>
            <label
              htmlFor="setup-confirm-password"
              className="mb-1 block text-micro font-medium text-fg-muted"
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
                className={AUTH_INPUT}
                placeholder="••••••••"
              />
              <CheckCircle2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-brand-700 bg-brand px-4 text-body font-medium text-white transition-colors hover:bg-brand-hover active:bg-brand-pressed disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{loading ? "Securing Router..." : "Create Owner & Launch Gateway"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="mt-6 text-center text-micro text-fg-subtle">
          Passwords are hashed with bcrypt on the local Bun runtime.
        </div>
      </section>
    </div>
  );
};
