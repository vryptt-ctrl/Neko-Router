import type React from "react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-brand text-white border border-brand-700 hover:bg-brand-hover active:bg-brand-pressed shadow-[var(--highlight-top)]",
  secondary:
    "bg-surface-2 text-fg border border-line hover:bg-surface-3 hover:border-line-strong active:bg-surface-4 shadow-[var(--highlight-top)]",
  ghost: "bg-transparent text-fg-muted border border-transparent hover:bg-surface-3 hover:text-fg",
  danger: "bg-danger-solid text-white border border-danger-solid hover:brightness-90",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-meta gap-1.5",
  md: "h-8 px-3 text-body-sm gap-1.5",
  lg: "h-9 px-4 text-body gap-2",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = "secondary",
  size = "md",
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}) => (
  <button
    type={type}
    disabled={disabled || loading}
    className={cn(
      "inline-flex select-none items-center justify-center rounded-control font-medium transition-colors duration-150",
      "cursor-pointer active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50",
      VARIANTS[variant],
      SIZES[size],
      className,
    )}
    {...rest}
  >
    {loading ? (
      <span
        aria-hidden="true"
        className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
    ) : null}
    {children}
  </button>
);

export interface IconButtonProps extends Omit<ButtonProps, "children"> {
  /** Accessible name, also used as the tooltip. */
  label: string;
  icon: React.ReactNode;
}

export const IconButton: React.FC<IconButtonProps> = ({
  label,
  icon,
  size = "md",
  className,
  ...rest
}) => (
  <Button
    aria-label={label}
    title={label}
    size={size}
    className={cn("px-0", size === "sm" ? "w-7" : size === "lg" ? "w-9" : "w-8", className)}
    {...rest}
  >
    {icon}
  </Button>
);
