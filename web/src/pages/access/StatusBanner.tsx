import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type React from "react";

interface AccessStatusBannerProps {
  status: { success: boolean; message: string };
}

export const AccessStatusBanner: React.FC<AccessStatusBannerProps> = ({ status }) => (
  <div
    role="status"
    className="flex items-center gap-2 rounded-control border border-line bg-surface-2 px-3 py-2 text-meta text-fg"
  >
    {status.success ? (
      <CheckCircle2 className="h-4 w-4 shrink-0 text-success-fg" />
    ) : (
      <AlertTriangle className="h-4 w-4 shrink-0 text-danger-fg" />
    )}
    <span>{status.message}</span>
  </div>
);
