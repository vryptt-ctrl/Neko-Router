import type React from "react";
import { cn } from "./cn";

export interface CardProps {
  className?: string;
  children: React.ReactNode;
}

/** Base panel: flat surface + hairline. Use only when a card groups a decision. */
export const Card: React.FC<CardProps> = ({ className, children }) => (
  <section
    className={cn(
      "rounded-card border border-line bg-surface-1 shadow-[var(--highlight-top),0_2px_4px_rgba(0,0,0,0.25)]",
      className,
    )}
  >
    {children}
  </section>
);

export const CardHeader: React.FC<CardProps> = ({ className, children }) => (
  <header
    className={cn(
      "flex items-center justify-between gap-2 border-b border-line px-4 py-3",
      className,
    )}
  >
    {children}
  </header>
);

export const CardTitle: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className,
  children,
}) => <h3 className={cn("text-body-sm font-semibold text-fg", className)}>{children}</h3>;

export const CardBody: React.FC<CardProps> = ({ className, children }) => (
  <div className={cn("p-4", className)}>{children}</div>
);
