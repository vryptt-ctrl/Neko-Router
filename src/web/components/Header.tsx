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
    <header className="sticky top-0 z-40 w-full border-b border-line topbar-surface [--topbar-surface-bg:var(--bg-base)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand */}
          <div className="flex items-center space-x-3">
            <img
              src="/android-chrome-192x192.png"
              alt="Neko-Router"
              width={40}
              height={40}
              decoding="async"
              className="w-10 h-10 rounded-xl shadow-sm"
            />
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-lg tracking-tight text-fg">
                  Neko<span className="text-fg-muted font-light">Router</span>
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-success-bg text-success-fg border border-success-border">
                  <Radio className="w-2.5 h-2.5 mr-1 animate-pulse" />
                  GATEWAY
                </span>
              </div>
              <p className="text-xs text-fg-subtle hidden sm:block">Ultra-low latency AI proxy</p>
            </div>
          </div>

          {/* Nav Tabs */}
          <nav className="hidden md:flex items-center space-x-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center space-x-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isActive ? "bg-surface-2 text-fg font-semibold" : "text-fg-subtle hover:text-fg hover:bg-surface-2"}`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right actions */}
          <div className="flex items-center space-x-2">
            <a
              href="/swagger"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium text-fg-muted border border-line rounded-lg hover:bg-surface-2 transition-colors"
              title="Open OpenAPI / Swagger Docs"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Swagger API</span>
            </a>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-fg-subtle hover:text-fg hover:bg-surface-2 transition-colors"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Logout */}
            <button
              type="button"
              onClick={onLogout}
              className="p-2 rounded-lg text-fg-subtle hover:text-danger-fg hover:bg-danger-bg transition-colors"
              title="Lock / Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Navigation Tabs */}
        <div className="flex md:hidden overflow-x-auto py-2 space-x-1 border-t border-line no-scrollbar">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap font-medium transition-colors ${isActive ? "bg-surface-2 text-fg" : "text-fg-subtle hover:bg-surface-2"}`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
