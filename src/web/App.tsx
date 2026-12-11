import { Loader2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { LoginScreen } from "./components/LoginScreen";
import { RegisterScreen } from "./components/RegisterScreen";
import { SetupScreen } from "./components/SetupScreen";
import { Sidebar } from "./components/Sidebar";
import { TabContent } from "./components/TabContent";
import { Topbar } from "./components/Topbar";
import { ConfirmProvider } from "./components/ui/ConfirmDialog";
import { ToastProvider } from "./components/ui/Toast";
import { type AuthStatus, apiRequest } from "./lib/api";

export const TAB_ROUTES: Record<string, string> = {
  dashboard: "/",
  "client-keys": "/keys",
  "upstream-keys": "/providers",
  "model-list": "/model-list",
  telemetry: "/telemetry",
  database: "/settings",
  access: "/access",
  playground: "/playground",
};

export const ROUTE_TO_TAB: Record<string, string> = {
  "/": "dashboard",
  "/overview": "dashboard",
  "/dashboard": "dashboard",
  "/keys": "client-keys",
  "/client-keys": "client-keys",
  "/endpoint-keys": "client-keys",
  "/providers": "upstream-keys",
  "/upstream-keys": "upstream-keys",
  "/upstreams": "upstream-keys",
  "/api-providers": "upstream-keys",
  "/api-provider": "upstream-keys",
  "/bandelbanget": "upstream-keys",
  "/model-list": "model-list",
  "/model-catalog": "model-list",
  "/telemetry": "telemetry",
  "/logs": "telemetry",
  "/settings": "database",
  "/database": "database",
  "/access": "access",
  "/users": "access",
  "/invites": "access",
  "/playground": "playground",
  "/chat": "playground",
};

export const PAGE_META: Record<string, { group: string; title: string; description: string }> = {
  dashboard: {
    group: "Workspace",
    title: "Overview & Metrics",
    description: "Traffic, tokens & latency",
  },
  playground: {
    group: "Workspace",
    title: "Playground",
    description: "Chat testing for any model",
  },
  "client-keys": {
    group: "Gateway",
    title: "Endpoint & Keys",
    description: "API keys & AI secret keys",
  },
  "upstream-keys": {
    group: "Gateway",
    title: "Upstream Providers",
    description: "OpenAI & Anthropic providers",
  },
  "model-list": {
    group: "Gateway",
    title: "Model Catalog",
    description: "Model IDs & live stats",
  },
  telemetry: {
    group: "Monitoring",
    title: "Live Telemetry",
    description: "Real-time token requests",
  },
  database: {
    group: "Settings",
    title: "Database & Settings",
    description: "SQLite WAL backup & system",
  },
  access: {
    group: "Settings",
    title: "Users & Invites",
    description: "Team access & invite codes",
  },
};

export function getTabFromLocation(): string {
  if (typeof window === "undefined") return "dashboard";

  const pathname = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const pathTab = ROUTE_TO_TAB[pathname];
  if (pathTab) {
    return pathTab;
  }

  const hash = window.location.hash.toLowerCase().replace(/^#\/?/, "");
  const hashTab = hash ? ROUTE_TO_TAB[`/${hash}`] : undefined;
  if (hash && hashTab) {
    return hashTab;
  }
  if (
    hash &&
    [
      "dashboard",
      "client-keys",
      "upstream-keys",
      "model-list",
      "telemetry",
      "database",
      "access",
      "playground",
    ].includes(hash)
  ) {
    return hash;
  }

  const params = new URLSearchParams(window.location.search);
  const tabParam = params.get("tab");
  const queryTab = tabParam ? ROUTE_TO_TAB[`/${tabParam}`] : undefined;
  if (tabParam && queryTab) {
    return queryTab;
  }
  if (
    tabParam &&
    [
      "dashboard",
      "client-keys",
      "upstream-keys",
      "api-providers",
      "model-list",
      "telemetry",
      "database",
      "access",
      "playground",
    ].includes(tabParam)
  ) {
    return tabParam;
  }

  const saved = localStorage.getItem("neko_active_tab");
  if (
    saved &&
    [
      "dashboard",
      "client-keys",
      "upstream-keys",
      "api-providers",
      "model-list",
      "telemetry",
      "database",
      "access",
      "playground",
    ].includes(saved)
  ) {
    return saved;
  }

  return "dashboard";
}

export const App: React.FC = () => {
  const [activeTab, setActiveTabState] = useState<string>(getTabFromLocation);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("neko_sidebar_collapsed") === "1";
    } catch (_e) {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("neko_sidebar_collapsed", sidebarCollapsed ? "1" : "0");
    } catch (_e) {
      // ignore
    }
  }, [sidebarCollapsed]);

  const handleTabChange = useCallback((tabId: string) => {
    setActiveTabState(tabId);
    try {
      localStorage.setItem("neko_active_tab", tabId);
      const targetPath = TAB_ROUTES[tabId] || "/";
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab: tabId }, "", targetPath);
      }
    } catch (_e) {
      // ignore
    }
  }, []);

  const openSidebar = useCallback(() => setSidebarOpen(true), []);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const toggleSidebarCollapsed = useCallback(() => setSidebarCollapsed((v) => !v), []);

  // Sync with browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const tab = getTabFromLocation();
      setActiveTabState(tab);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Sync initial URL if loaded on root but with saved tab or hash
  useEffect(() => {
    try {
      const targetPath = TAB_ROUTES[activeTab] || "/";
      if (window.location.pathname === "/" && targetPath !== "/") {
        window.history.replaceState({ tab: activeTab }, "", targetPath);
      }
    } catch (_e) {
      // ignore
    }
  }, [activeTab]);

  const checkAuth = useCallback(async () => {
    try {
      const status = await apiRequest<AuthStatus>("/api/auth/status");
      setAuthStatus(status);
    } catch (e) {
      console.error("Auth check failed:", e);
      setAuthStatus({ setupRequired: false, authenticated: false, user: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const handleLogout = useCallback(async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch (_e) {
      // ignore
    }
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-fg-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  // 1. Forced first setup when no accounts exist yet
  if (authStatus?.setupRequired) {
    return (
      <SetupScreen
        setupTokenRequired={authStatus?.setupTokenRequired}
        onSetupSuccess={() => {
          checkAuth();
        }}
      />
    );
  }

  // 2. Public registration screen (invite code required)
  if (
    !authStatus?.authenticated &&
    typeof window !== "undefined" &&
    window.location.pathname.replace(/\/+$/, "") === "/register"
  ) {
    return (
      <RegisterScreen
        onRegisterSuccess={() => {
          checkAuth();
        }}
      />
    );
  }

  // 3. Login Screen if not authenticated
  if (!authStatus?.authenticated) {
    return (
      <LoginScreen
        turnstileSiteKey={authStatus?.turnstileSiteKey}
        turnstileEnabled={authStatus?.turnstileEnabled}
        onLoginSuccess={() => {
          checkAuth();
        }}
      />
    );
  }

  // 3. Main Router Dashboard with SaaS app shell
  const currentMeta = PAGE_META[activeTab] || {
    group: "Workspace",
    title: "Gateway Dashboard",
    description: "Neko-Router Control Panel",
  };

  return (
    <ToastProvider>
      <ConfirmProvider>
        <div className="h-screen flex bg-canvas text-fg overflow-hidden">
          <Sidebar
            activeTab={activeTab}
            setActiveTab={handleTabChange}
            isOpen={sidebarOpen}
            onClose={closeSidebar}
            currentUser={authStatus?.user}
            collapsed={sidebarCollapsed}
          />

          <div
            className={`flex h-screen min-h-0 min-w-0 flex-1 flex-col lg:transition-[padding-left] lg:duration-200 ${
              sidebarCollapsed ? "lg:pl-16" : "lg:pl-60"
            }`}
          >
            <Topbar
              group={currentMeta.group}
              title={currentMeta.title}
              onOpenSidebar={openSidebar}
              collapsed={sidebarCollapsed}
              onToggleCollapsed={toggleSidebarCollapsed}
              currentUser={authStatus?.user}
              onLogout={handleLogout}
              onNavigate={handleTabChange}
            />

            <main className="min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
                <TabContent activeTab={activeTab} currentUser={authStatus?.user} />
              </div>
            </main>
          </div>
        </div>
      </ConfirmProvider>
    </ToastProvider>
  );
};

export default App;
