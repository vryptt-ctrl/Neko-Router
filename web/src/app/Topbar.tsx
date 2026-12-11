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
    <header className="topbar-surface sticky top-0 z-30 flex h-12 w-full shrink-0 items-center border-b border-line-subtle">
      <div className="flex w-full items-center justify-between gap-3 px-3 sm:px-4 lg:px-6">
        {/* Left: navigation toggles + mobile page title */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenSidebar}
            className="rounded-control p-1.5 text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg lg:hidden"
            aria-label="Open sidebar"
          >
            <Menu className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapsed}
            className="hidden rounded-control p-1.5 text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          {/* The page itself renders the full title; the topbar only needs it
              on mobile, where the sidebar is hidden. */}
          <div className="flex min-w-0 items-center gap-1.5 text-meta lg:hidden">
            <span className="hidden text-fg-subtle sm:inline">{group}</span>
            <span className="hidden text-fg-disabled sm:inline">/</span>
            <span className="truncate font-medium text-fg-muted">{title}</span>
          </div>
        </div>

        {/* Right: quick actions */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <a
            href="/swagger"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-control px-2 py-1.5 text-meta font-medium text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg"
            aria-label="OpenAPI Docs"
            title="OpenAPI Docs"
          >
            <BookOpen className="h-4 w-4" />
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
