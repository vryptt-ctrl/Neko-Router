import type React from "react";

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Accessible name when no visible label is associated. */
  label?: string;
}

export const Toggle: React.FC<ToggleProps> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
      checked ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3"
    }`}
  >
    <span
      aria-hidden="true"
      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm transition duration-150 ${
        checked ? "translate-x-4" : "translate-x-0"
      }`}
    />
  </button>
);
