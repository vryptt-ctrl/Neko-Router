import { ArrowRight, Lock, ShieldCheck, UserRound } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { type AuthStatus, apiRequest } from "../lib/api";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          callback?: (token: string) => void;
          "error-callback"?: (error?: any) => void;
          "expired-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

interface LoginScreenProps {
  onLoginSuccess: () => void;
  turnstileSiteKey?: string;
  turnstileEnabled?: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  turnstileSiteKey,
  turnstileEnabled,
}) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [siteKey, setSiteKey] = useState<string>(turnstileSiteKey || "");
  const [turnstileActive, setTurnstileActive] = useState<boolean>(
    Boolean(turnstileEnabled && turnstileSiteKey),
  );
  const [turnstileToken, setTurnstileToken] = useState<string>("");

  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);

  // Preserve the previous autoFocus behavior without the a11y-flagged attribute.
  useEffect(() => {
    usernameRef.current?.focus();
  }, []);

  // Sync or fetch Turnstile config
  useEffect(() => {
    if (turnstileSiteKey !== undefined) {
      setSiteKey(turnstileSiteKey);
      setTurnstileActive(Boolean(turnstileEnabled && turnstileSiteKey));
    } else {
      apiRequest<AuthStatus>("/api/auth/status")
        .then((res) => {
          if (res?.turnstileSiteKey && res?.turnstileEnabled) {
            setSiteKey(res.turnstileSiteKey);
            setTurnstileActive(true);
          }
        })
        .catch(() => {});
    }
  }, [turnstileSiteKey, turnstileEnabled]);

  // Load and render Turnstile widget
  useEffect(() => {
    if (!turnstileActive || !siteKey) return;

    let isMounted = true;

    const renderWidget = () => {
      if (!isMounted || !turnstileContainerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) return;

      try {
        widgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
          sitekey: siteKey,
          theme: "dark",
          callback: (token: string) => {
            if (isMounted) {
              setTurnstileToken(token);
              setError("");
            }
          },
          "expired-callback": () => {
            if (isMounted) setTurnstileToken("");
          },
          "error-callback": () => {
            if (isMounted) {
              setTurnstileToken("");
              setError("Cloudflare Turnstile challenge error. Please refresh.");
            }
          },
        });
      } catch (e) {
        console.error("Turnstile render error:", e);
      }
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      let script = document.getElementById("cf-turnstile-script") as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement("script");
        script.id = "cf-turnstile-script";
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }

      const interval = setInterval(() => {
        if (window.turnstile) {
          clearInterval(interval);
          renderWidget();
        }
      }, 100);

      return () => {
        clearInterval(interval);
      };
    }

    return () => {
      isMounted = false;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch (_e) {}
        widgetIdRef.current = null;
      }
    };
  }, [turnstileActive, siteKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          username: username.trim(),
          password,
          turnstileToken: turnstileActive ? turnstileToken : undefined,
        }),
      });
      onLoginSuccess();
    } catch (err: any) {
      setError(err.message || "Invalid username or password.");
      if (turnstileActive && widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.reset(widgetIdRef.current);
          setTurnstileToken("");
        } catch (_e) {}
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-sm skeuo-card p-8">
        <div className="text-center mb-6">
          <img
            src="/android-chrome-192x192.png"
            alt="Neko-Router"
            width={48}
            height={48}
            decoding="async"
            className="inline-block w-12 h-12 rounded-lg border border-line shadow-popover mb-3"
          />
          <h1 className="text-xl font-bold tracking-tight text-fg">Neko-Router Gateway</h1>
          <p className="mt-1 text-xs text-fg-subtle">
            Sign in to unlock the router control dashboard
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
              htmlFor="login-username"
              className="block text-xs font-medium text-fg-muted mb-1"
            >
              Username
            </label>
            <div className="relative">
              <input
                id="login-username"
                ref={usernameRef}
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3 py-2.5 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="your username"
              />
              <UserRound className="w-4 h-4 text-fg-subtle absolute left-3 top-3" />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-fg-muted mb-1"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2.5 pl-9 rounded-md skeuo-inset text-fg text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="••••••••"
              />
              <Lock className="w-4 h-4 text-fg-subtle absolute left-3 top-3" />
            </div>
          </div>

          {/* Cloudflare Turnstile Container */}
          {turnstileActive && (
            <div className="flex flex-col items-center justify-center pt-2 min-h-[66px]">
              <div ref={turnstileContainerRef} className="cf-turnstile-wrapper" />
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !username || !password || (turnstileActive && !turnstileToken)}
            className="w-full mt-4 py-2.5 px-4 rounded-md skeuo-btn-primary font-medium text-sm flex items-center justify-center space-x-2 disabled:opacity-50 cursor-pointer"
          >
            <span>{loading ? "Verifying..." : "Unlock Dashboard"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 text-center text-xs text-fg-muted flex flex-col items-center justify-center space-y-1">
          <div className="flex items-center space-x-1">
            <Lock className="w-3 h-3" />
            <span>Protected by Bun.password bcrypt auth</span>
          </div>
          {turnstileActive && (
            <div className="flex items-center space-x-1 text-[11px] text-fg-subtle">
              <ShieldCheck className="w-3 h-3 text-success-fg" />
              <span>Cloudflare Turnstile Active</span>
            </div>
          )}
          <a
            href="/register"
            className="mt-2 text-fg-muted hover:text-fg-muted underline underline-offset-2"
          >
            Have an invite code? Create an account
          </a>
        </div>
      </div>
    </div>
  );
};
