import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Copies text to the clipboard and tracks which item was copied last, resetting
 * after `resetMs`. The generic id lets callers track booleans, key ids, or tab
 * names with the same hook.
 */
export function useCopyToClipboard<T = string>(resetMs = 2000) {
  const [copied, setCopied] = useState<T | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copy = useCallback(
    async (text: string, id: T) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(id);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(null), resetMs);
      } catch (_e) {
        // Clipboard unavailable (insecure context or denied permission).
      }
    },
    [resetMs],
  );

  return { copied, copy };
}
