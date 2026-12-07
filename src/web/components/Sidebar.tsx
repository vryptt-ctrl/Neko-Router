import React from "react";
import {
  KeyRound,
  Layers,
  Boxes,
  Activity,
  Database,
  BarChart3,
  X,
  Users,
  FlaskConical,
} from "lucide-react";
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

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isOpen,
  onClose,
  currentUser,
  collapsed,
}) => {
  const navigation: NavSection[] = [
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
      items: [
        { id: "telemetry", label: "Live Telemetry", icon: Activity },
      ],
    },
    {
      group: "Settings",
      items: [
        { id: "database", label: "Database & Settings", icon: Database },
        ...(currentUser?.role === "owner"
          ? [
              {
                id: "access",
                label: "Users & Invites",
                icon: Users,
              },
            ]
          : []),
      ],
    },
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-scrim backdrop-blur-xs lg:hidden transition-opacity"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 bg-subtle border-r border-line-subtle flex flex-col transition-[transform,width] duration-200 ease-in-out lg:translate-x-0 ${
          isOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"
        } ${collapsed ? "lg:w-[72px]" : "lg:w-64"}`}
      >
        {/* Brand Header */}
        <div
          className={`h-14 px-3 border-b border-line-subtle flex items-center shrink-0 ${
            collapsed ? "lg:justify-center" : ""
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <div
              className={`flex items-center gap-2.5 min-w-0 ${
                collapsed ? "lg:mx-auto" : ""
              }`}
            >
              <img
                src="/android-chrome-192x192.png"
                alt="Neko-Router"
                className="w-8 h-8 rounded-md border border-line shadow-popover shrink-0"
              />
              {!collapsed && (
                <div className="min-w-0">
                  <div className="font-bold text-sm tracking-tight text-fg truncate">
                    Neko<span className="text-fg-muted font-normal">Router</span>
                  </div>
                  <div className="text-[10px] text-fg-subtle truncate">
                    Gateway
                  </div>
                </div>
              )}
              {collapsed && (
                <div className="min-w-0 lg:hidden">
                  <div className="font-bold text-sm tracking-tight text-fg truncate">
                    Neko<span className="text-fg-muted font-normal">Router</span>
                  </div>
                  <div className="text-[10px] text-fg-subtle truncate">
                    Gateway
                  </div>
                </div>
              )}
            </div>

            {/* Mobile close button */}
            <button
              onClick={onClose}
              className="lg:hidden p-1.5 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-3"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation List */}
        <div className="flex-1 overflow-y-auto px-2 py-3 space-y-3">
          {navigation.map((section, sectionIndex) => (
            <div key={section.group} className="space-y-1">
              <div
                className={`px-2.5 text-[10px] font-bold tracking-wider text-fg-subtle uppercase ${
                  collapsed ? "lg:hidden" : ""
                }`}
              >
                {section.group}
              </div>
              {collapsed && sectionIndex > 0 && (
                <div className="hidden lg:block h-px bg-line-subtle mx-2 my-2" />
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
                      onClick={(e) => {
                        e.preventDefault();
                        setActiveTab(item.id);
                        onClose();
                      }}
                      className={`relative flex items-center gap-3 rounded-md px-2.5 py-2 text-xs transition-colors group cursor-pointer ${
                        collapsed ? "lg:justify-center lg:px-0" : ""
                      } ${
                        isActive
                          ? "bg-brand-subtle text-brand-300 font-medium"
                          : "text-fg-muted hover:bg-surface-3 hover:text-fg"
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-0.5 rounded-full bg-brand-400" />
                      )}
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? "text-brand-300"
                            : "text-fg-subtle group-hover:text-fg-muted"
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
        </div>

        {/* User identity */}
        {currentUser && (
          <div className="border-t border-line-subtle p-2 shrink-0">
            <div
              className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 ${
                collapsed ? "lg:justify-center lg:px-0" : ""
              }`}
              title={collapsed ? `${currentUser.username} (${currentUser.role})` : undefined}
            >
              <div className="w-7 h-7 rounded-full bg-brand-subtle text-brand-300 grid place-items-center text-[10px] font-bold border border-brand-500/30 shrink-0">
                {userInitials(currentUser.username)}
              </div>
              <div className={`min-w-0 flex-1 ${collapsed ? "lg:hidden" : ""}`}>
                <div className="text-xs font-medium text-fg truncate">
                  {currentUser.username}
                </div>
                <div className="text-[10px] text-fg-subtle capitalize">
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
