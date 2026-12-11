import {
  Activity,
  BarChart3,
  Boxes,
  Database,
  FlaskConical,
  KeyRound,
  Layers,
  Users,
  X,
} from "lucide-react";
import type React from "react";
import { memo, useCallback, useMemo } from "react";
import { TAB_ROUTES } from "../App";
import type { AuthUser } from "../lib/api";

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isOpen: boolean;
  onClose: () => void;
  currentUser?: AuthUser | null;
  collapsed: boolean;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  group: string;
  items: NavItem[];
}

function userInitials(username: string): string {
  const clean = (username || "?").replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 2) || "?").toUpperCase();
}

/** Static navigation structure, hoisted so it is not rebuilt every render. */
const BASE_NAVIGATION: NavSection[] = [
  {
    group: "Workspace",
    items: [
      { id: "dashboard", label: "Overview & Metrics", icon: BarChart3 },
      { id: "playground", label: "Playground", icon: FlaskConical },
    ],
  },
  {
    group: "Gateway",
    items: [
      { id: "client-keys", label: "Endpoint & Keys", icon: KeyRound },
      { id: "upstream-keys", label: "Upstream Providers", icon: Layers },
      { id: "model-list", label: "Model Catalog", icon: Boxes },
    ],
  },
  {
    group: "Monitoring",
    items: [{ id: "telemetry", label: "Live Telemetry", icon: Activity }],
  },
  {
    group: "Settings",
    items: [{ id: "database", label: "Database & Settings", icon: Database }],
  },
];

const OWNER_NAV_ITEM: NavItem = { id: "access", label: "Users & Invites", icon: Users };

const SidebarComponent: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isOpen,
  onClose,
  currentUser,
  collapsed,
}) => {
  const navigation = useMemo<NavSection[]>(() => {
    if (currentUser?.role !== "owner") return BASE_NAVIGATION;
    return BASE_NAVIGATION.map((section) =>
      section.group === "Settings"
        ? { ...section, items: [...section.items, OWNER_NAV_ITEM] }
        : section,
    );
  }, [currentUser?.role]);

  const handleNavigate = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>, tabId: string) => {
      event.preventDefault();
      setActiveTab(tabId);
      onClose();
    },
    [setActiveTab, onClose],
  );

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-scrim animate-backdrop-in lg:hidden"
        />
      )}

      {/* Sidebar container */}
      <aside
        aria-label="Primary navigation"
        className={`fixed top-0 bottom-0 left-0 z-50 flex w-64 flex-col border-r border-line-subtle bg-subtle transition-[transform] duration-200 ease-in-out lg:translate-x-0 lg:transition-[transform,width] ${
          isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        } ${collapsed ? "lg:w-[64px]" : "lg:w-60"}`}
      >
        {/* Brand */}
        <div
          className={`flex h-14 shrink-0 items-center border-b border-line-subtle px-3 ${
            collapsed ? "lg:justify-center" : ""
          }`}
        >
          <div className="flex w-full items-center justify-between">
            <div className={`flex min-w-0 items-center gap-2.5 ${collapsed ? "lg:mx-auto" : ""}`}>
              <img
                src="/favicon-32x32.png"
                alt=""
                width={28}
                height={28}
                decoding="async"
                className="h-7 w-7 shrink-0 rounded-control border border-line"
              />
              <div className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
                <div className="truncate text-body-sm font-semibold tracking-tight text-fg">
                  Neko<span className="font-normal text-fg-muted">Router</span>
                </div>
                <div className="truncate text-micro text-fg-subtle">AI Gateway</div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-control p-1.5 text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg lg:hidden"
              aria-label="Close sidebar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
          {navigation.map((section, sectionIndex) => (
            <div key={section.group}>
              <div
                className={`px-2 pb-1 text-micro font-medium uppercase tracking-wider text-fg-subtle ${
                  collapsed ? "lg:hidden" : ""
                }`}
              >
                {section.group}
              </div>
              {collapsed && sectionIndex > 0 && (
                <div className="mx-2 mb-2 hidden h-px bg-line-subtle lg:block" />
              )}

              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const href = TAB_ROUTES[item.id] || "/";
                  return (
                    <a
                      key={item.id}
                      href={href}
                      title={collapsed ? item.label : undefined}
                      aria-current={isActive ? "page" : undefined}
                      onClick={(e) => handleNavigate(e, item.id)}
                      className={`group relative flex items-center gap-2.5 rounded-control px-2 py-1.5 text-body-sm transition-colors ${
                        collapsed ? "lg:justify-center lg:px-0" : ""
                      } ${
                        isActive
                          ? "bg-surface-2 font-medium text-fg"
                          : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1/2 h-3.5 w-0.5 -translate-y-1/2 rounded-full bg-brand-500" />
                      )}
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? "text-brand-300" : "text-fg-subtle group-hover:text-fg-muted"
                        }`}
                      />
                      <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>
                        {item.label}
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User identity */}
        {currentUser && (
          <div className="shrink-0 border-t border-line-subtle p-2">
            <div
              className={`flex items-center gap-2.5 rounded-control px-2 py-1.5 ${
                collapsed ? "lg:justify-center lg:px-0" : ""
              }`}
              title={collapsed ? `${currentUser.username} (${currentUser.role})` : undefined}
            >
              <div className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line bg-surface-3 text-micro font-semibold text-fg-muted">
                {userInitials(currentUser.username)}
              </div>
              <div className={`min-w-0 flex-1 ${collapsed ? "lg:hidden" : ""}`}>
                <div className="truncate text-meta font-medium text-fg">{currentUser.username}</div>
                <div className="truncate text-micro capitalize text-fg-subtle">
                  {currentUser.role}
                </div>
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
};

export const Sidebar = memo(SidebarComponent);
