// OAuth flow state and handlers for GitHub Copilot, Google Antigravity and OpenAI Codex.

import type { Dispatch, SetStateAction } from "react";
import { useEffect, useRef, useState } from "react";
import { apiRequest, type UpstreamKeyEntryItem, type UpstreamKeyItem } from "../../lib/api";
import { type FormKeyEntry, PRESET_PROVIDERS, type ProviderPreset } from "./presets";

interface UseOAuthFlowsOptions {
  loadUpstreams: (silent?: boolean) => Promise<void>;
  activeConnectionsUpstream: UpstreamKeyItem | null;
  setActiveConnectionsUpstream: Dispatch<SetStateAction<UpstreamKeyItem | null>>;
  setConnectionsList: Dispatch<SetStateAction<UpstreamKeyEntryItem[]>>;
  isModalOpen: boolean;
  setFormKeys: Dispatch<SetStateAction<FormKeyEntry[]>>;
  upstreams: UpstreamKeyItem[];
  openCreateModal: (preset?: Partial<ProviderPreset> | "openai" | "anthropic") => void;
}

export function useOAuthFlows({
  loadUpstreams,
  activeConnectionsUpstream,
  setActiveConnectionsUpstream,
  setConnectionsList,
  isModalOpen,
  setFormKeys,
  upstreams,
  openCreateModal,
}: UseOAuthFlowsOptions) {
  // GitHub Copilot Device Code Flow State
  const [copilotModalOpen, setCopilotModalOpen] = useState(false);
  const [copilotDeviceInfo, setCopilotDeviceInfo] = useState<{
    device_code: string;
    user_code: string;
    verification_uri: string;
    interval: number;
    expires_in: number;
  } | null>(null);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotChecking, setCopilotChecking] = useState(false);
  const [copilotStatus, setCopilotStatus] = useState<"idle" | "polling" | "success" | "error">(
    "idle",
  );
  const [copilotStatusText, setCopilotStatusText] = useState("");
  const [copilotError, setCopilotError] = useState("");
  const [copilotCopied, setCopilotCopied] = useState(false);
  const [copilotTargetUpstream, setCopilotTargetUpstream] = useState<UpstreamKeyItem | null>(null);

  const copilotPollTimeoutRef = useRef<any>(null);
  const copilotPollingActiveRef = useRef<boolean>(false);
  const copilotDeviceInfoRef = useRef<typeof copilotDeviceInfo>(null);
  const copilotTargetUpstreamRef = useRef<UpstreamKeyItem | null>(null);
  const copilotIntervalSecRef = useRef<number>(6);

  // Codex polling timers live in refs so closing the modal or unmounting the tab
  // cannot leave an interval (or the auto-close timeout) running.
  const codexPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const codexCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codexModalOpenRef = useRef(false);

  const stopCodexPolling = () => {
    if (codexPollTimerRef.current) {
      clearInterval(codexPollTimerRef.current);
      codexPollTimerRef.current = null;
    }
    if (codexCloseTimerRef.current) {
      clearTimeout(codexCloseTimerRef.current);
      codexCloseTimerRef.current = null;
    }
  };

  // Antigravity Google OAuth Flow State
  const [antigravityModalOpen, setAntigravityModalOpen] = useState(false);
  const [antigravityAuthUrl, setAntigravityAuthUrl] = useState("");
  const [antigravityCode, setAntigravityCode] = useState("");
  const [antigravityLoading, setAntigravityLoading] = useState(false);
  const [antigravityStatus, setAntigravityStatus] = useState<
    "idle" | "authorizing" | "exchanging" | "success" | "error"
  >("idle");
  const [antigravityStatusText, setAntigravityStatusText] = useState("");
  const [antigravityError, setAntigravityError] = useState("");
  const [antigravityTargetUpstream, setAntigravityTargetUpstream] =
    useState<UpstreamKeyItem | null>(null);

  // OpenAI Codex OAuth Flow State
  const [codexModalOpen, setCodexModalOpen] = useState(false);
  const [codexAuthUrl, setCodexAuthUrl] = useState("");
  const [codexCodeVerifier, setCodexCodeVerifier] = useState("");
  const [codexCode, setCodexCode] = useState("");
  const [codexLoading, setCodexLoading] = useState(false);
  const [codexStatus, setCodexStatus] = useState<
    "idle" | "authorizing" | "polling" | "exchanging" | "success" | "error"
  >("idle");
  const [codexStatusText, setCodexStatusText] = useState("");
  const [codexError, setCodexError] = useState("");
  const [codexTargetUpstream, setCodexTargetUpstream] = useState<UpstreamKeyItem | null>(null);
  const [codexLocalPort, setCodexLocalPort] = useState(1455);

  codexModalOpenRef.current = codexModalOpen;

  // biome-ignore lint/correctness/useExhaustiveDependencies: run once on mount; loadUpstreams is recreated every render and must not restart polling
  useEffect(() => {
    loadUpstreams();
    return () => {
      copilotPollingActiveRef.current = false;
      if (copilotPollTimeoutRef.current) {
        clearTimeout(copilotPollTimeoutRef.current);
        copilotPollTimeoutRef.current = null;
      }
      stopCodexPolling();
    };
  }, []);

  const closeCopilotModal = () => {
    copilotPollingActiveRef.current = false;
    if (copilotPollTimeoutRef.current) {
      clearTimeout(copilotPollTimeoutRef.current);
      copilotPollTimeoutRef.current = null;
    }
    setCopilotModalOpen(false);
    setCopilotChecking(false);
  };

  const applyCopilotAccount = async (
    token: string,
    accountLabel: string,
    target?: UpstreamKeyItem | null,
  ) => {
    const effectiveTarget =
      target || (activeConnectionsUpstream ? activeConnectionsUpstream : null);

    if (effectiveTarget) {
      const newEntry = {
        name: accountLabel,
        key: token,
        isActive: true,
      };
      const updatedEntries = [
        ...(effectiveTarget.keyEntries || []).map((k) => ({
          id: k.id,
          name: k.name,
          key: k.key,
          isActive: k.isActive,
        })),
        newEntry,
      ];

      await apiRequest(`/api/upstreams/${effectiveTarget.id}`, {
        method: "PUT",
        body: JSON.stringify({
          keyEntries: updatedEntries,
        }),
      });

      if (activeConnectionsUpstream && activeConnectionsUpstream.id === effectiveTarget.id) {
        setActiveConnectionsUpstream((prev) =>
          prev ? { ...prev, keyEntries: updatedEntries as any } : prev,
        );
        setConnectionsList((prev) => [
          ...prev,
          {
            id: `k_${Date.now()}`,
            name: accountLabel,
            maskedKey: `${token.slice(0, 6)}...${token.slice(-4)}`,
            isActive: true,
          },
        ]);
      }

      await loadUpstreams();
    } else if (isModalOpen) {
      setFormKeys((prev) => {
        const filtered = prev.filter((k) => k.key.trim().length > 0);
        return [
          ...filtered,
          {
            id: `k_${Date.now()}`,
            name: accountLabel,
            key: token,
            isActive: true,
            showSecret: false,
          },
        ];
      });
    } else {
      const existing = upstreams.find(
        (u) => u.baseUrl?.includes("githubcopilot.com") || u.name.toLowerCase().includes("copilot"),
      );
      if (existing) {
        const newEntry = {
          name: accountLabel,
          key: token,
          isActive: true,
        };
        const updatedEntries = [
          ...(existing.keyEntries || []).map((k) => ({
            id: k.id,
            name: k.name,
            key: k.key,
            isActive: k.isActive,
          })),
          newEntry,
        ];
        await apiRequest(`/api/upstreams/${existing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            keyEntries: updatedEntries,
          }),
        });
        await loadUpstreams();
      } else {
        const preset = PRESET_PROVIDERS.find((p) => p.id === "github-copilot");
        openCreateModal(preset);
        setFormKeys([
          {
            id: `k_${Date.now()}`,
            name: accountLabel,
            key: token,
            isActive: true,
            showSecret: false,
          },
        ]);
      }
    }
  };

  const checkCopilotToken = async (manual = false) => {
    const devInfo = copilotDeviceInfoRef.current;
    if (!devInfo?.device_code) return;
    if (manual) setCopilotChecking(true);

    try {
      const pollRes = await apiRequest<{
        status: "pending" | "slow_down" | "expired" | "success" | "error";
        accessToken?: string;
        username?: string;
        avatarUrl?: string;
        copilotActive?: boolean;
        interval?: number;
        error?: string;
      }>("/api/upstreams/copilot/poll-token", {
        method: "POST",
        body: JSON.stringify({ deviceCode: devInfo.device_code }),
      });

      if (!copilotPollingActiveRef.current) return;

      if (pollRes.status === "success" && pollRes.accessToken) {
        copilotPollingActiveRef.current = false;
        if (copilotPollTimeoutRef.current) {
          clearTimeout(copilotPollTimeoutRef.current);
          copilotPollTimeoutRef.current = null;
        }
        setCopilotStatus("success");
        const accountLabel = `@${pollRes.username || "github-user"}`;
        setCopilotStatusText(`Successfully connected as ${accountLabel}!`);

        await applyCopilotAccount(
          pollRes.accessToken,
          accountLabel,
          copilotTargetUpstreamRef.current,
        );

        setTimeout(() => {
          closeCopilotModal();
        }, 1800);
        return;
      }

      if (pollRes.status === "slow_down") {
        copilotIntervalSecRef.current = Math.max(
          copilotIntervalSecRef.current + 5,
          pollRes.interval || 10,
        );
        setCopilotStatusText(
          `Waiting for authorization on GitHub (pacing: ${copilotIntervalSecRef.current}s)...`,
        );
      } else if (pollRes.status === "pending") {
        setCopilotStatus("polling");
        setCopilotStatusText("Waiting for authorization on GitHub...");
      } else if (pollRes.status === "expired" || pollRes.status === "error") {
        copilotPollingActiveRef.current = false;
        setCopilotStatus("error");
        setCopilotError(pollRes.error || "Authorization expired or was denied.");
        return;
      }
    } catch (e: any) {
      console.warn("Copilot poll request error:", e);
    } finally {
      if (manual) setCopilotChecking(false);
    }

    if (copilotPollingActiveRef.current) {
      copilotPollTimeoutRef.current = setTimeout(() => {
        checkCopilotToken(false);
      }, copilotIntervalSecRef.current * 1000);
    }
  };

  const startCopilotOAuth = async (targetUpstream?: UpstreamKeyItem | null) => {
    // Clear any previous active polling
    copilotPollingActiveRef.current = false;
    if (copilotPollTimeoutRef.current) {
      clearTimeout(copilotPollTimeoutRef.current);
      copilotPollTimeoutRef.current = null;
    }

    const effectiveTarget =
      targetUpstream || (activeConnectionsUpstream ? activeConnectionsUpstream : null);
    setCopilotTargetUpstream(effectiveTarget);
    copilotTargetUpstreamRef.current = effectiveTarget;

    setCopilotLoading(true);
    setCopilotError("");
    setCopilotStatus("idle");
    setCopilotStatusText("Requesting GitHub verification code...");
    setCopilotCopied(false);
    setCopilotModalOpen(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        device_code: string;
        user_code: string;
        verification_uri: string;
        interval: number;
        expires_in: number;
        error?: string;
      }>("/api/upstreams/copilot/device-code", { method: "POST" });

      if (!res.success || !res.device_code) {
        throw new Error(res.error || "Failed to retrieve authorization code from GitHub");
      }

      setCopilotDeviceInfo(res);
      copilotDeviceInfoRef.current = res;
      setCopilotLoading(false);
      setCopilotStatus("polling");
      setCopilotStatusText("Waiting for authorization on GitHub...");

      // Auto-copy code to clipboard
      try {
        await navigator.clipboard.writeText(res.user_code);
        setCopilotCopied(true);
      } catch (_e) {}

      // Safe pacing interval (minimum 6 seconds to avoid GitHub's tight rate limiter)
      const baseInterval = Math.max(6, (res.interval || 5) + 1);
      copilotIntervalSecRef.current = baseInterval;
      copilotPollingActiveRef.current = true;

      // Start recursive polling loop
      copilotPollTimeoutRef.current = setTimeout(() => {
        checkCopilotToken(false);
      }, baseInterval * 1000);
    } catch (err: any) {
      setCopilotLoading(false);
      setCopilotStatus("error");
      setCopilotError(err?.message || "Failed to connect to GitHub server");
    }
  };

  const startAntigravityOAuth = async (targetUpstream?: UpstreamKeyItem | null) => {
    setAntigravityTargetUpstream(targetUpstream || null);
    setAntigravityLoading(true);
    setAntigravityError("");
    setAntigravityCode("");
    setAntigravityStatus("idle");
    setAntigravityStatusText("Generating Google OAuth URL...");
    setAntigravityModalOpen(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        authUrl: string;
        redirectUri?: string;
        error?: string;
      }>("/api/upstreams/antigravity/auth-url", { method: "POST" });

      if (!res.success || !res.authUrl) {
        throw new Error(res.error || "Failed to generate Antigravity authorization URL");
      }

      setAntigravityAuthUrl(res.authUrl);
      setAntigravityLoading(false);
      setAntigravityStatus("authorizing");
      setAntigravityStatusText("Ready for Google Sign-In authorization.");
    } catch (err: any) {
      setAntigravityLoading(false);
      setAntigravityStatus("error");
      setAntigravityError(err?.message || "Failed to connect to Antigravity authorization service");
    }
  };

  const handleExchangeAntigravity = async () => {
    if (!antigravityCode.trim()) {
      setAntigravityError(
        "Please paste the authorization code, redirected callback URL, or active ya29 token",
      );
      return;
    }

    setAntigravityLoading(true);
    setAntigravityError("");
    setAntigravityStatus("exchanging");
    setAntigravityStatusText("Exchanging code for Google credentials...");

    try {
      const res = await apiRequest<{
        success: boolean;
        accessToken: string;
        refreshToken?: string;
        expiresIn?: number;
        email?: string;
        name?: string;
        projectId?: string;
        error?: string;
      }>("/api/upstreams/antigravity/exchange", {
        method: "POST",
        body: JSON.stringify({ code: antigravityCode.trim() }),
      });

      if (!res.success || !res.accessToken) {
        throw new Error(res.error || "Failed to exchange authorization code");
      }

      const accountLabel = res.email
        ? `@${res.email}`
        : res.name
          ? `@${res.name}`
          : "@antigravity-account";
      setAntigravityStatus("success");
      setAntigravityStatusText(`Successfully connected as ${accountLabel}!`);

      const newEntry = {
        name: accountLabel,
        key: res.accessToken,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresIn ? Date.now() + res.expiresIn * 1000 : undefined,
        isActive: true,
      };

      const effectiveTarget =
        antigravityTargetUpstream || (activeConnectionsUpstream ? activeConnectionsUpstream : null);
      if (effectiveTarget) {
        const updatedEntries = [
          ...(effectiveTarget.keyEntries || []).map((k) => ({
            id: k.id,
            name: k.name,
            key: k.key,
            refreshToken: k.refreshToken,
            expiresAt: k.expiresAt,
            isActive: k.isActive,
          })),
          newEntry,
        ];
        await apiRequest(`/api/upstreams/${effectiveTarget.id}`, {
          method: "PUT",
          body: JSON.stringify({
            keyEntries: updatedEntries,
          }),
        });

        if (activeConnectionsUpstream && activeConnectionsUpstream.id === effectiveTarget.id) {
          setActiveConnectionsUpstream((prev) =>
            prev ? { ...prev, keyEntries: updatedEntries as any } : prev,
          );
          setConnectionsList((prev) => [
            ...prev,
            {
              id: `k_${Date.now()}`,
              name: accountLabel,
              maskedKey: `${res.accessToken.slice(0, 6)}...${res.accessToken.slice(-4)}`,
              isActive: true,
            },
          ]);
        }

        await loadUpstreams();
      } else if (isModalOpen) {
        setFormKeys((prev) => {
          const filtered = prev.filter((k) => k.key.trim().length > 0);
          return [
            ...filtered,
            {
              id: `k_${Date.now()}`,
              name: accountLabel,
              key: res.accessToken,
              refreshToken: res.refreshToken,
              expiresAt: res.expiresIn ? Date.now() + res.expiresIn * 1000 : undefined,
              isActive: true,
              showSecret: false,
            },
          ];
        });
      } else {
        const existing = upstreams.find(
          (u) =>
            u.baseUrl?.includes("cloudcode-pa.googleapis.com") ||
            u.name.toLowerCase().includes("antigravity"),
        );
        if (existing) {
          await apiRequest(`/api/upstreams/${existing.id}`, {
            method: "PUT",
            body: JSON.stringify({
              keyEntries: [
                ...(existing.keyEntries || []).map((k) => ({
                  id: k.id,
                  name: k.name,
                  key: k.key,
                  refreshToken: k.refreshToken,
                  expiresAt: k.expiresAt,
                  isActive: k.isActive,
                })),
                newEntry,
              ],
            }),
          });
          await loadUpstreams();
        } else {
          const preset = PRESET_PROVIDERS.find((p) => p.id === "antigravity");
          openCreateModal(preset);
          setFormKeys([
            {
              id: `k_${Date.now()}`,
              name: accountLabel,
              key: res.accessToken,
              refreshToken: res.refreshToken,
              expiresAt: res.expiresIn ? Date.now() + res.expiresIn * 1000 : undefined,
              isActive: true,
              showSecret: false,
            },
          ]);
        }
      }

      setTimeout(() => {
        setAntigravityModalOpen(false);
      }, 1800);
    } catch (err: any) {
      setAntigravityStatus("error");
      setAntigravityError(err?.message || "Code exchange failed");
    } finally {
      setAntigravityLoading(false);
    }
  };

  const applyCodexAccount = async (newEntry: any, targetUpstream?: UpstreamKeyItem | null) => {
    const effectiveTarget =
      targetUpstream || (activeConnectionsUpstream ? activeConnectionsUpstream : null);
    if (effectiveTarget) {
      const updatedEntries = [
        ...(effectiveTarget.keyEntries || []).map((k) => ({
          id: k.id,
          name: k.name,
          key: k.key,
          refreshToken: k.refreshToken,
          expiresAt: k.expiresAt,
          isActive: k.isActive,
        })),
        newEntry,
      ];
      await apiRequest(`/api/upstreams/${effectiveTarget.id}`, {
        method: "PUT",
        body: JSON.stringify({
          keyEntries: updatedEntries,
        }),
      });

      if (activeConnectionsUpstream && activeConnectionsUpstream.id === effectiveTarget.id) {
        setActiveConnectionsUpstream((prev) =>
          prev ? { ...prev, keyEntries: updatedEntries as any } : prev,
        );
        setConnectionsList((prev) => [
          ...prev,
          {
            id: `k_${Date.now()}`,
            name: newEntry.name,
            maskedKey: `${newEntry.key.slice(0, 6)}...${newEntry.key.slice(-4)}`,
            isActive: true,
          },
        ]);
      }

      await loadUpstreams();
    } else if (isModalOpen) {
      setFormKeys((prev) => {
        const filtered = prev.filter((k) => k.key.trim().length > 0);
        return [
          ...filtered,
          {
            id: `k_${Date.now()}`,
            name: newEntry.name,
            key: newEntry.key,
            refreshToken: newEntry.refreshToken,
            expiresAt: newEntry.expiresAt,
            isActive: true,
            showSecret: false,
          },
        ];
      });
    } else {
      const existing = upstreams.find(
        (u) =>
          u.baseUrl?.includes("chatgpt.com/backend-api/codex") ||
          u.name.toLowerCase().includes("codex"),
      );
      if (existing) {
        await apiRequest(`/api/upstreams/${existing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            keyEntries: [
              ...(existing.keyEntries || []).map((k) => ({
                id: k.id,
                name: k.name,
                key: k.key,
                refreshToken: k.refreshToken,
                expiresAt: k.expiresAt,
                isActive: k.isActive,
              })),
              newEntry,
            ],
          }),
        });
        await loadUpstreams();
      } else {
        const preset = PRESET_PROVIDERS.find((p) => p.id === "openai-codex");
        openCreateModal(preset);
        setFormKeys([
          {
            id: `k_${Date.now()}`,
            name: newEntry.name,
            key: newEntry.key,
            refreshToken: newEntry.refreshToken,
            expiresAt: newEntry.expiresAt,
            isActive: true,
            showSecret: false,
          },
        ]);
      }
    }
  };

  const startCodexOAuth = async (targetUpstream?: UpstreamKeyItem | null) => {
    setCodexTargetUpstream(targetUpstream || null);
    setCodexLoading(true);
    setCodexError("");
    setCodexCode("");
    setCodexStatus("idle");
    setCodexStatusText("Starting local listener on port 1455...");
    setCodexModalOpen(true);

    try {
      const res = await apiRequest<{
        success: boolean;
        authUrl: string;
        state: string;
        codeVerifier: string;
        localPort: number;
        serverRunning: boolean;
        error?: string;
      }>("/api/upstreams/codex/auth-url", { method: "POST" });

      if (!res.success || !res.authUrl) {
        throw new Error(res.error || "Failed to initialize OpenAI Codex authorization");
      }

      setCodexAuthUrl(res.authUrl);
      setCodexCodeVerifier(res.codeVerifier);
      setCodexLocalPort(res.localPort || 1455);
      setCodexLoading(false);
      setCodexStatus("authorizing");
      setCodexStatusText("Waiting for OpenAI authorization callback on http://localhost:1455...");

      // Start polling status for automatic local callback capture
      stopCodexPolling();
      const pollStartedAt = Date.now();
      codexPollTimerRef.current = setInterval(async () => {
        if (!codexModalOpenRef.current || Date.now() - pollStartedAt > 5 * 60 * 1000) {
          stopCodexPolling();
          return;
        }
        try {
          const statusRes = await apiRequest<{
            success: boolean;
            status: "pending" | "done" | "error" | "expired";
            result?: {
              accessToken: string;
              refreshToken?: string;
              expiresAt?: number;
              email?: string;
              name?: string;
            };
            error?: string;
          }>(`/api/upstreams/codex/status?state=${encodeURIComponent(res.state)}`);

          if (statusRes.status === "done" && statusRes.result) {
            stopCodexPolling();
            const tokens = statusRes.result;
            const accountLabel = tokens.email
              ? `@${tokens.email}`
              : tokens.name
                ? `@${tokens.name}`
                : "@openai-codex";
            setCodexStatus("success");
            setCodexStatusText(`Successfully connected as ${accountLabel}!`);

            const newEntry = {
              name: accountLabel,
              key: tokens.accessToken,
              refreshToken: tokens.refreshToken,
              expiresAt: tokens.expiresAt,
              isActive: true,
            };

            await applyCodexAccount(newEntry, targetUpstream);
            codexCloseTimerRef.current = setTimeout(() => {
              setCodexModalOpen(false);
            }, 1800);
          } else if (statusRes.status === "error") {
            stopCodexPolling();
            setCodexStatus("error");
            setCodexError(statusRes.error || "Authorization failed");
          }
        } catch {
          // Retry
        }
      }, 2000);
    } catch (err: any) {
      setCodexLoading(false);
      setCodexStatus("error");
      setCodexError(err?.message || "Failed to connect to Codex authorization service");
    }
  };

  const handleExchangeCodex = async () => {
    if (!codexCode.trim()) {
      setCodexError(
        "Please paste the authorization code, redirected callback URL, or active ChatGPT token",
      );
      return;
    }

    setCodexLoading(true);
    setCodexError("");
    setCodexStatus("exchanging");
    setCodexStatusText("Verifying credentials...");

    try {
      const trimmed = codexCode.trim();
      let res: any;

      if (trimmed.startsWith("eyJ") && !trimmed.includes("http") && !trimmed.includes("code=")) {
        // Direct JWT Access token import
        res = await apiRequest<{
          success: boolean;
          accessToken: string;
          email?: string;
          name?: string;
          expiresAt?: number;
          error?: string;
        }>("/api/upstreams/codex/import-token", {
          method: "POST",
          body: JSON.stringify({ accessToken: trimmed }),
        });
      } else {
        // Exchange code with PKCE
        res = await apiRequest<{
          success: boolean;
          accessToken: string;
          refreshToken?: string;
          expiresAt?: number;
          email?: string;
          name?: string;
          error?: string;
        }>("/api/upstreams/codex/exchange", {
          method: "POST",
          body: JSON.stringify({
            code: trimmed,
            codeVerifier: codexCodeVerifier,
          }),
        });
      }

      if (!res.success || !res.accessToken) {
        throw new Error(res.error || "Failed to exchange or verify credentials");
      }

      const accountLabel = res.email
        ? `@${res.email}`
        : res.name
          ? `@${res.name}`
          : "@openai-codex";
      setCodexStatus("success");
      setCodexStatusText(`Successfully connected as ${accountLabel}!`);

      const newEntry = {
        name: accountLabel,
        key: res.accessToken,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
        isActive: true,
      };

      await applyCodexAccount(newEntry, codexTargetUpstream);

      setTimeout(() => {
        setCodexModalOpen(false);
      }, 1800);
    } catch (err: any) {
      setCodexStatus("error");
      setCodexError(err?.message || "Verification failed");
    } finally {
      setCodexLoading(false);
    }
  };

  return {
    copilotModalOpen,
    setCopilotModalOpen,
    copilotDeviceInfo,
    setCopilotDeviceInfo,
    copilotLoading,
    setCopilotLoading,
    copilotChecking,
    setCopilotChecking,
    copilotStatus,
    setCopilotStatus,
    copilotStatusText,
    setCopilotStatusText,
    copilotError,
    setCopilotError,
    copilotCopied,
    setCopilotCopied,
    copilotTargetUpstream,
    setCopilotTargetUpstream,
    closeCopilotModal,
    checkCopilotToken,
    startCopilotOAuth,
    antigravityModalOpen,
    setAntigravityModalOpen,
    antigravityAuthUrl,
    setAntigravityAuthUrl,
    antigravityCode,
    setAntigravityCode,
    antigravityLoading,
    setAntigravityLoading,
    antigravityStatus,
    setAntigravityStatus,
    antigravityStatusText,
    setAntigravityStatusText,
    antigravityError,
    setAntigravityError,
    antigravityTargetUpstream,
    setAntigravityTargetUpstream,
    startAntigravityOAuth,
    handleExchangeAntigravity,
    codexModalOpen,
    setCodexModalOpen,
    codexAuthUrl,
    setCodexAuthUrl,
    codexCodeVerifier,
    setCodexCodeVerifier,
    codexCode,
    setCodexCode,
    codexLoading,
    setCodexLoading,
    codexStatus,
    setCodexStatus,
    codexStatusText,
    setCodexStatusText,
    codexError,
    setCodexError,
    codexTargetUpstream,
    setCodexTargetUpstream,
    codexLocalPort,
    setCodexLocalPort,
    startCodexOAuth,
    handleExchangeCodex,
  };
}
