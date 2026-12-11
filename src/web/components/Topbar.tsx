import { BookOpen, Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type React from "react";
import { memo } from "react";
import type { AuthUser } from "../lib/api";
import { UserMenu } from "./UserMenu";

interface TopbarProps {
  group: string;
  title: string;
  onOpenSidebar: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  currentUser?: AuthUser | null;
  onLogout: () => void;
  onNavigate: (tab: string) => void;
}

const TopbarComponent: React.FC<TopbarProps> = ({
  group,
  title,
  onOpenSidebar,
  collapsed,
  onToggleCollapsed,
  currentUser,
  onLogout,
  onNavigate,
}) => {
  return (
    <header className="sticky top-0 z-30 w-full h-14 border-b border-line-subtle topbar-surface flex items-center shrink-0">
      <div className="w-full px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-3">
        {/* Left: sidebar toggles + breadcrumb */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenSidebar}
            className="lg:hidden p-1.5 rounded-md text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors"
            aria-label="Open sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapsed}
            className="hidden lg:inline-flex p-1.5 rounded-md text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          <div className="flex items-center gap-1.5 text-[11px] min-w-0">
            <span className="text-fg-subtle hidden sm:inline">{group}</span>
            <span className="text-fg-disabled hidden sm:inline">/</span>
            <span className="text-fg-muted font-medium truncate">{title}</span>
          </div>
        </div>

        {/* Right: quick actions */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <a
            href="/swagger"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors"
            aria-label="OpenAPI Docs"
            title="OpenAPI Docs"
          >
            <BookOpen className="w-4 h-4" />
            <span className="hidden md:inline">Docs</span>
          </a>

          {currentUser && (
            <UserMenu user={currentUser} onLogout={onLogout} onNavigate={onNavigate} />
          )}
        </div>
      </div>
    </header>
  );
};

export const Topbar = memo(TopbarComponent);
