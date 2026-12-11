import {
  Activity,
  BarChart3,
  BookOpen,
  Database,
  Key,
  Layers,
  LogOut,
  Moon,
  Radio,
  Sun,
} from "lucide-react";
import type React from "react";

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  theme: "light" | "dark";
  toggleTheme: () => void;
  onLogout: () => void;
}

const tabButtonClass = (isActive: boolean) =>
  `flex h-8 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-body-sm font-medium transition-colors ${
    isActive ? "bg-brand-subtle text-brand-300" : "text-fg-muted hover:bg-surface-2 hover:text-fg"
  }`;

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  theme,
  toggleTheme,
  onLogout,
}) => {
  const tabs = [
    { id: "dashboard", label: "Dashboard", icon: BarChart3 },
    { id: "client-keys", label: "Client Keys", icon: Key },
    { id: "upstream-keys", label: "Upstream Keys", icon: Layers },
    { id: "telemetry", label: "Logs & Telemetry", icon: Activity },
    { id: "database", label: "Database & Settings", icon: Database },
  ];

  return (
    <header className="sticky top-0 z-40 w-full border-b border-line bg-canvas">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/android-chrome-192x192.png"
              alt="Neko-Router"
              width={32}
              height={32}
              decoding="async"
              className="h-8 w-8 shrink-0 rounded-control border border-line"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-section font-semibold tracking-tight text-fg">
                  Neko<span className="font-light text-fg-muted">Router</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-micro font-medium uppercase tracking-wider text-success-fg">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  Gateway
                </span>
              </div>
              <p className="hidden text-micro text-fg-subtle sm:block">
                Ultra-low latency AI proxy
              </p>
            </div>
          </div>

          {/* Nav Tabs */}
          <nav className="hidden items-center gap-1 md:flex">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={tabButtonClass(isActive)}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right actions */}
          <div className="flex shrink-0 items-center gap-1">
            <a
              href="/swagger"
              target="_blank"
              rel="noreferrer"
              className="hidden h-8 items-center gap-1.5 rounded-control border border-line px-2.5 text-meta font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg sm:inline-flex"
              title="Open OpenAPI / Swagger Docs"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Swagger API</span>
            </a>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="grid h-8 w-8 place-items-center rounded-control text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Logout */}
            <button
              type="button"
              onClick={onLogout}
              className="grid h-8 w-8 place-items-center rounded-control text-fg-subtle transition-colors hover:bg-danger-bg hover:text-danger-fg"
              aria-label="Lock / Logout"
              title="Lock / Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile Navigation Tabs */}
        <div className="no-scrollbar flex gap-1 overflow-x-auto py-2 md:hidden">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={tabButtonClass(isActive)}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
