import { X } from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef } from "react";
import { cn } from "./cn";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  /** Accessible name when no visible title is rendered. */
  ariaLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Tailwind max-width class, e.g. "max-w-2xl". */
  maxWidth?: string;
  className?: string;
  /** When false, Escape and backdrop clicks do not close the modal. */
  dismissible?: boolean;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Only the topmost open modal reacts to Escape/Tab, so stacked dialogs (e.g. an
// OAuth flow on top of the provider form) behave like nested native dialogs.
const modalStack: symbol[] = [];

/**
 * Accessible dialog: Escape closes, focus is trapped while open, and focus
 * returns to the previously active element on close.
 */
export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  ariaLabel,
  children,
  footer,
  maxWidth = "max-w-lg",
  className,
  dismissible = true,
}) => {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;

  useEffect(() => {
    if (!open) return;

    const stackId = Symbol("modal");
    modalStack.push(stackId);

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const getFocusable = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        (element) => element.offsetParent !== null,
      );

    (getFocusable()[0] ?? panel)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== stackId) return;

      if (event.key === "Escape") {
        if (!dismissibleRef.current) return;
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const items = getFocusable();
      if (items.length === 0) {
        event.preventDefault();
        panel?.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const index = modalStack.indexOf(stackId);
      if (index >= 0) modalStack.splice(index, 1);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop click-to-close is a pointer convenience; keyboard users have Escape and the close button.
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-xs animate-backdrop-in"
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title && ariaLabel ? ariaLabel : undefined}
        tabIndex={-1}
        className={cn(
          "w-full rounded-modal border border-line-strong bg-surface-2 p-5 shadow-modal outline-none sm:p-6",
          "animate-modal-in",
          "max-h-[90vh] overflow-y-auto",
          maxWidth,
          className,
        )}
      >
        {title ? (
          <header className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3">
            <h2 id={titleId} className="text-body font-semibold text-fg">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="cursor-pointer rounded-control p-1 text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
        ) : null}

        {children}

        {footer ? (
          <footer className="mt-4 flex justify-end gap-2 border-t border-line pt-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
};
