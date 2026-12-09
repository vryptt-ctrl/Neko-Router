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
        className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="w-7 h-7 rounded-full bg-brand-subtle text-brand-300 grid place-items-center text-[10px] font-bold border border-brand-500/30">
          {initials(user.username)}
        </span>
        <span className="hidden md:block max-w-[120px] truncate font-medium">{user.username}</span>
        <ChevronDown className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-2 w-56 skeuo-popover rounded-lg p-1.5 z-50"
        >
          <div className="px-2.5 py-2 border-b border-line-subtle mb-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-fg truncate">{user.username}</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded uppercase font-bold bg-brand-subtle text-brand-300 border border-brand-500/30">
                {user.role}
              </span>
            </div>
            <div className="text-[10px] text-fg-subtle mt-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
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
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            Account settings
          </button>

          <a
            role="menuitem"
            href="/swagger"
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpen(false)}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            OpenAPI Docs
          </a>

          <div className="my-1 border-t border-line-subtle" />

          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={logoutAll}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-fg-muted hover:bg-surface-3 hover:text-fg transition-colors disabled:opacity-50"
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            Sign out all devices
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-danger-fg hover:bg-danger-bg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>

          <div className="px-2.5 pt-2 pb-1 text-[9px] text-fg-subtle font-mono border-t border-line-subtle mt-1">
            Neko-Router v1.0.0
          </div>
        </div>
      )}
    </div>
  );
};
