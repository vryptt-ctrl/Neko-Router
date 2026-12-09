import type React from "react";
import { cn } from "./cn";

const CONTROL_BASE =
  "w-full rounded-control border border-line-input bg-canvas px-3 text-body-sm text-fg outline-none transition-colors " +
  "placeholder:text-fg-subtle shadow-[inset_0_2px_4px_rgba(0,0,0,0.35)] " +
  "focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50";

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className,
  ...rest
}) => <input className={cn(CONTROL_BASE, "h-8", className)} {...rest} />;

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className,
  ...rest
}) => <textarea className={cn(CONTROL_BASE, "min-h-16 resize-y py-1.5", className)} {...rest} />;

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className,
  children,
  ...rest
}) => (
  <select className={cn(CONTROL_BASE, "h-8 cursor-pointer", className)} {...rest}>
    {children}
  </select>
);

export interface FieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

/** Label above, control, then hint or error below. */
export const Field: React.FC<FieldProps> = ({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}) => (
  <div className={cn("space-y-1", className)}>
    <label
      htmlFor={htmlFor}
      className="block text-micro font-semibold uppercase tracking-wider text-fg-muted"
    >
      {label}
    </label>
    {children}
    {error ? (
      <p className="text-micro text-danger-fg">{error}</p>
    ) : hint ? (
      <p className="text-micro text-fg-subtle">{hint}</p>
    ) : null}
  </div>
);
