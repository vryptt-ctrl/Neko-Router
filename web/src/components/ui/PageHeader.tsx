import type React from "react";
import { cn } from "./cn";

export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/** Page title block: title, optional description and right-aligned actions. */
export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  actions,
  children,
  className,
}) => (
  <div className={cn("space-y-3", className)}>
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="truncate text-page font-semibold tracking-tight text-fg">{title}</h1>
        {description ? <p className="mt-0.5 text-meta text-fg-subtle">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
    {children}
  </div>
);

export interface ToolbarProps {
  left?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}

/** Filter/search row above a table or list. */
export const Toolbar: React.FC<ToolbarProps> = ({ left, right, className }) => (
  <div className={cn("flex flex-wrap items-center justify-between gap-2", className)}>
    <div className="flex min-w-0 flex-wrap items-center gap-2">{left}</div>
    {right ? <div className="flex shrink-0 items-center gap-2">{right}</div> : null}
  </div>
);

export interface StatProps {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger" | "info" | "brand";
  className?: string;
}

const STAT_TONES: Record<NonNullable<StatProps["tone"]>, string> = {
  neutral: "text-fg",
  success: "text-success-fg",
  warning: "text-warning-fg",
  danger: "text-danger-fg",
  info: "text-info-fg",
  brand: "text-brand-300",
};

/** Compact KPI block: label, big tabular value, optional hint. */
export const Stat: React.FC<StatProps> = ({ label, value, hint, tone = "neutral", className }) => (
  <div className={cn("min-w-0", className)}>
    <div className="truncate text-micro font-medium uppercase tracking-wider text-fg-subtle">
      {label}
    </div>
    <div className={cn("mt-1 truncate text-metric font-semibold tabular-nums", STAT_TONES[tone])}>
      {value}
    </div>
    {hint ? <div className="mt-0.5 truncate text-micro text-fg-subtle">{hint}</div> : null}
  </div>
);
