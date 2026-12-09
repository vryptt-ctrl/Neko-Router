import { Server } from "lucide-react";
import type React from "react";
import type { SystemInfo } from "../../lib/api";
import { Card, CardTitle } from "../ui";
import { formatBytes, formatUptime } from "./format";

interface SystemDiagnosticsCardProps {
  systemInfo: SystemInfo | null;
}

export const SystemDiagnosticsCard: React.FC<SystemDiagnosticsCardProps> = ({ systemInfo }) => (
  <Card className="lg:col-span-2 p-6 space-y-4">
    <div className="flex items-center justify-between pb-2 border-b border-line">
      <div className="flex items-center space-x-2">
        <Server className="w-5 h-5 text-success-fg" />
        <CardTitle>Runtime Diagnostics & Engine</CardTitle>
      </div>
    </div>

    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
      <Card className="skeuo-card-subtle p-3">
        <span className="text-fg-subtle block text-[10px]">Bun Runtime</span>
        <span className="font-mono font-bold text-fg">v{systemInfo?.bunVersion || "..."}</span>
      </Card>

      <Card className="skeuo-card-subtle p-3">
        <span className="text-fg-subtle block text-[10px]">Memory (RSS)</span>
        <span className="font-mono font-bold text-fg">{systemInfo?.memory?.rssMb || 0} MB</span>
      </Card>

      <Card className="skeuo-card-subtle p-3">
        <span className="text-fg-subtle block text-[10px]">Database Size</span>
        <span className="font-mono font-bold text-fg">
          {systemInfo ? formatBytes(systemInfo.dbSizeBytes) : "..."}
        </span>
      </Card>

      <Card className="skeuo-card-subtle p-3">
        <span className="text-fg-subtle block text-[10px]">Uptime</span>
        <span className="font-mono font-bold text-fg">
          {systemInfo ? formatUptime(systemInfo.uptimeSeconds) : "..."}
        </span>
      </Card>
    </div>
  </Card>
);
