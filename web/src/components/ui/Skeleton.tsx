import type React from "react";
import { cn } from "./cn";

/** Shimmer block matching the final layout. Preferred over spinners for lists. */
export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div aria-hidden="true" className={cn("animate-pulse rounded-control bg-surface-3", className)} />
);

export const SkeletonRows: React.FC<{ rows?: number; className?: string }> = ({
  rows = 3,
  className,
}) => (
  <div className={cn("space-y-2", className)}>
    {Array.from({ length: rows }, (_, index) => (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
        key={index}
        className="flex items-center gap-3 rounded-control border border-line-subtle p-3"
      >
        <Skeleton className="h-8 w-8 rounded-full" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-2.5 w-1/2" />
        </div>
        <Skeleton className="h-6 w-16" />
      </div>
    ))}
  </div>
);
