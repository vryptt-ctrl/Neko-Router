import { ArrowRight, CheckCircle2, Lock, Ticket, UserRound } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../lib/api";

interface RegisterScreenProps {
  onRegisterSuccess: () => void;
}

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
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-md skeuo-card p-8">
        <div className="text-center mb-6">
          <img
            src="/android-chrome-192x192.png"
            alt="Neko-Router"
            width={48}
            height={48}
            decoding="async"
            className="inline-block w-12 h-12 rounded-lg border border-line shadow-popover mb-3"
          />
          <h1 className="text-xl font-bold tracking-tight text-fg">Join Neko-Router</h1>
          <p className="mt-1 text-xs text-fg-subtle">
            Create your account with an invite code from the owner
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="register-invite-code"
              className="block text-xs font-medium text-fg-muted mb-1"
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
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm font-mono focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="Paste your invite code"
              />
              <Ticket className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-username"
              className="block text-xs font-medium text-fg-muted mb-1"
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
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="choose a username"
              />
              <UserRound className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-password"
              className="block text-xs font-medium text-fg-muted mb-1"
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
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="••••••••"
              />
              <Lock className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-confirm-password"
              className="block text-xs font-medium text-fg-muted mb-1"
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
                className="w-full px-3 py-2 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="••••••••"
              />
              <CheckCircle2 className="w-4 h-4 text-fg-subtle absolute left-3 top-2.5" />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-4 py-2.5 px-4 rounded-md skeuo-btn-primary font-medium text-sm flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            <span>{loading ? "Creating account..." : "Create Account"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 text-center text-xs text-fg-subtle">
          Already have an account?{" "}
          <a href="/" className="underline underline-offset-2 hover:text-fg-muted">
            Sign in
          </a>
        </div>
      </div>
    </div>
  );
};
