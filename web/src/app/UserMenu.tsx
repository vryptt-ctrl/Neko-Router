import {
  BookOpen,
  ChevronDown,
  LogOut,
  MonitorSmartphone,
  Settings,
  ShieldCheck,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "../components/ui";
import { type AuthUser, apiRequest } from "../lib/api";

interface UserMenuProps {
  user: AuthUser;
  onLogout: () => void;
  onNavigate: (tab: string) => void;
}

function initials(username: string): string {
  const clean = (username || "?").replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 2) || "?").toUpperCase();
}

const menuItemClass =
  "flex h-8 w-full items-center gap-2 rounded-control px-2.5 text-meta text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg";

export const UserMenu: React.FC<UserMenuProps> = ({ user, onLogout, onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const logoutAll = async () => {
    setBusy(true);
    try {
      await apiRequest("/api/auth/logout-all", { method: "POST" });
      window.location.href = "/";
    } catch (_e) {
      setBusy(false);
    }
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-2 rounded-control px-1.5 text-meta text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-subtle text-micro font-semibold text-brand-300">
          {initials(user.username)}
        </span>
        <span className="hidden max-w-[120px] truncate font-medium md:block">{user.username}</span>
        <ChevronDown className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-60 rounded-card border border-line bg-surface-2 p-1 shadow-popover"
        >
          <div className="mb-1 border-b border-line-subtle px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-body-sm font-semibold text-fg">{user.username}</span>
              <Badge
                tone={user.role === "owner" ? "warning" : "info"}
                className="uppercase tracking-wider"
              >
                {user.role}
              </Badge>
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-micro text-fg-subtle">
              <ShieldCheck className="h-3 w-3" />
              Signed in
            </div>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onNavigate(user.role === "owner" ? "access" : "database");
            }}
            className={menuItemClass}
          >
            <Settings className="h-4 w-4" />
            Account settings
          </button>

          <a
            role="menuitem"
            href="/swagger"
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpen(false)}
            className={menuItemClass}
          >
            <BookOpen className="h-4 w-4" />
            OpenAPI Docs
          </a>

          <div className="my-1 border-t border-line-subtle" />

          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={logoutAll}
            className={`${menuItemClass} disabled:opacity-50`}
          >
            <MonitorSmartphone className="h-4 w-4" />
            Sign out all devices
          </button>

          <div className="my-1 border-t border-line-subtle" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex h-8 w-full items-center gap-2 rounded-control px-2.5 text-meta text-danger-fg transition-colors hover:bg-danger-bg"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>

          <div className="mt-1 border-t border-line-subtle px-2.5 pb-1 pt-2 font-mono text-micro text-fg-subtle">
            Neko-Router v1.0.0
          </div>
        </div>
      )}
    </div>
  );
};
