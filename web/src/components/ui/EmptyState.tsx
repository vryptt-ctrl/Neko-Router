import type React from "react";
import { cn } from "./cn";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className,
}) => (
  <div
    className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}
  >
    {icon ? <div className="mb-3 text-fg-subtle opacity-60">{icon}</div> : null}
    <p className="text-body-sm font-semibold text-fg-muted">{title}</p>
    {description ? <p className="mt-1 max-w-md text-meta text-fg-subtle">{description}</p> : null}
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);
