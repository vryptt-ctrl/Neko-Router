import { AlertTriangle, ArrowRight, Lock, ShieldCheck, UserRound } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { type AuthStatus, apiRequest } from "../../lib/api";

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

const AUTH_INPUT =
  "h-10 w-full rounded-control border border-line-input bg-canvas px-3 pl-9 text-body-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-ring focus:ring-2 focus:ring-ring/30";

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
          <h1 className="text-page font-semibold tracking-tight text-fg">Neko-Router Gateway</h1>
          <p className="mt-1 text-meta text-fg-subtle">
            Sign in to unlock the router control dashboard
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
              htmlFor="login-username"
              className="mb-1 block text-micro font-medium text-fg-muted"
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
                className={AUTH_INPUT}
                placeholder="your username"
              />
              <UserRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1 block text-micro font-medium text-fg-muted"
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
                className={AUTH_INPUT}
                placeholder="••••••••"
              />
              <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-subtle" />
            </div>
          </div>

          {/* Cloudflare Turnstile Container */}
          {turnstileActive && (
            <div className="flex min-h-[66px] flex-col items-center justify-center pt-2">
              <div ref={turnstileContainerRef} className="cf-turnstile-wrapper" />
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !username || !password || (turnstileActive && !turnstileToken)}
            className="mt-2 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-brand-700 bg-brand px-4 text-body font-medium text-white transition-colors hover:bg-brand-hover active:bg-brand-pressed disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{loading ? "Verifying..." : "Unlock Dashboard"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="mt-6 flex flex-col items-center gap-1 text-center text-micro text-fg-subtle">
          <span className="inline-flex items-center gap-1">
            <Lock className="h-3 w-3" />
            Protected by Bun.password bcrypt auth
          </span>
          {turnstileActive && (
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3 w-3 text-success-fg" />
              Cloudflare Turnstile Active
            </span>
          )}
          <a
            href="/register"
            className="mt-2 text-fg-muted underline underline-offset-2 hover:text-fg"
          >
            Have an invite code? Create an account
          </a>
        </div>
      </section>
    </div>
  );
};
