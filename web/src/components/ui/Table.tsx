import type React from "react";
import { cn } from "./cn";

/** Scrollable table shell with a consistent header and row treatment. */
export const TableShell: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className,
  children,
}) => (
  <div className={cn("overflow-x-auto", className)}>
    <table className="w-full min-w-[640px] text-left text-body-sm">{children}</table>
  </div>
);

export const TableHead: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className,
  children,
}) => (
  <thead
    className={cn(
      "sticky top-0 z-10 border-b border-line bg-surface-2 text-micro font-medium uppercase tracking-wider text-fg-subtle",
      className,
    )}
  >
    {children}
  </thead>
);

export const TableBody: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className,
  children,
}) => (
  <tbody className={cn("divide-y divide-line-subtle text-fg-muted", className)}>{children}</tbody>
);

export const Th: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...rest
}) => (
  <th scope="col" className={cn("px-4 py-2.5 font-medium", className)} {...rest}>
    {children}
  </th>
);

export const Td: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...rest
}) => (
  <td className={cn("px-4 py-2.5 align-middle", className)} {...rest}>
    {children}
  </td>
);

/** Right-aligned, tabular numeric cell for counts, tokens, latency and cost. */
export const TdNumeric: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...rest
}) => (
  <Td className={cn("text-right font-mono tabular-nums", className)} {...rest}>
    {children}
  </Td>
);

export const ThNumeric: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...rest
}) => (
  <Th className={cn("text-right", className)} {...rest}>
    {children}
  </Th>
);

export const Tr: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  className,
  children,
  ...rest
}) => (
  <tr className={cn("transition-colors hover:bg-surface-2", className)} {...rest}>
    {children}
  </tr>
);
