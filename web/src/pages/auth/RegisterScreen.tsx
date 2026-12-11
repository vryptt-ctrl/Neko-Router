import { AlertTriangle, ArrowRight, CheckCircle2, Lock, Ticket, UserRound } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../../lib/api";

interface RegisterScreenProps {
  onRegisterSuccess: () => void;
}

const AUTH_INPUT =
  "h-10 w-full rounded-control border border-line-input bg-canvas px-3 pl-9 text-body-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-ring focus:ring-2 focus:ring-ring/30";

function getInviteFromUrl(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("invite") || "";
}

export const RegisterScreen: React.FC<RegisterScreenProps> = ({ onRegisterSuccess }) => {
  const [inviteCode, setInviteCode] = useState(getInviteFromUrl);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const inviteCodeRef = useRef<HTMLInputElement>(null);

  // Preserve the previous autoFocus behavior without the a11y-flagged attribute.
  useEffect(() => {
    inviteCodeRef.current?.focus();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!inviteCode.trim()) {
      setError("Invite code is required");
      return;
    }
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

    setLoading(true);
    try {
      await apiRequest("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          inviteCode: inviteCode.trim(),
          username: username.trim(),
          password,
        }),
      });
      onRegisterSuccess();
    } catch (err: any) {
      setError(err.message || "Registration failed. The invite may be invalid.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <section className="w-full max-w-sm rounded-card border border-line bg-surface-1 p-6 sm:p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/android-chrome-192x192.png"
            alt="Neko-Router"
            width={40}
            height={40}
            decoding="async"
            className="mb-3 h-10 w-10 rounded-control border border-line bg-surface-2"
          />
          <h1 className="text-page font-semibold tracking-tight text-fg">Join Neko-Router</h1>
          <p className="mt-1 text-meta text-fg-subtle">
            Create your account with an invite code from the owner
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
              htmlFor="register-invite-code"
              className="mb-1 block text-micro font-medium text-fg-muted"
            >
              Invite Code
            </label>
            <div className="relative">
              <input
                id="register-invite-code"
                ref={inviteCodeRef}
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                className={`${AUTH_INPUT} font-mono`}
                placeholder="Paste your invite code"
              />
              <Ticket className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-username"
              className="mb-1 block text-micro font-medium text-fg-muted"
            >
              Username
            </label>
            <div className="relative">
              <input
                id="register-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={AUTH_INPUT}
                placeholder="choose a username"
              />
              <UserRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-password"
              className="mb-1 block text-micro font-medium text-fg-muted"
            >
              Password (min 8 characters)
            </label>
            <div className="relative">
              <input
                id="register-password"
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
              htmlFor="register-confirm-password"
              className="mb-1 block text-micro font-medium text-fg-muted"
            >
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="register-confirm-password"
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
            <span>{loading ? "Creating account..." : "Create Account"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="mt-6 text-center text-micro text-fg-subtle">
          Already have an account?{" "}
          <a href="/" className="text-fg-muted underline underline-offset-2 hover:text-fg">
            Sign in
          </a>
        </div>
      </section>
    </div>
  );
};
