import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type React from "react";

interface AccessStatusBannerProps {
  status: { success: boolean; message: string };
}

export const AccessStatusBanner: React.FC<AccessStatusBannerProps> = ({ status }) => (
  <div
    className={`p-3 rounded-md text-xs flex items-center space-x-2 ${status.success ? "bg-success-bg border border-success-border text-success-fg" : "bg-danger-bg border border-danger-border text-danger-fg"}`}
  >
    {status.success ? (
      <CheckCircle2 className="w-4 h-4 shrink-0" />
    ) : (
      <AlertTriangle className="w-4 h-4 shrink-0" />
    )}
    <span>{status.message}</span>
  </div>
);
