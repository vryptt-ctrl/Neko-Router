import { useEffect, useRef } from "react";

/**
 * Periodically runs a callback while the tab is visible.
 * Pauses automatically when the document is hidden and resumes on focus.
 */
export function useAutoRefresh(
  callback: () => void | Promise<void>,
  intervalMs = 30000,
  enabled = true,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;

    let cancelled = false;
    let running = false;
    let timer: number | undefined;

    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState === "visible" && !running) {
        running = true;
        try {
          await callbackRef.current();
        } catch (_e) {
          // Individual loaders already handle their own errors.
        } finally {
          running = false;
        }
      }
      schedule();
    };

    const schedule = () => {
      if (!cancelled) timer = window.setTimeout(tick, intervalMs);
    };

    schedule();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (timer) window.clearTimeout(timer);
        void tick();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [intervalMs, enabled]);
}
