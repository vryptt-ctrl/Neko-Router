import { Server } from "lucide-react";
import type React from "react";
import { Card, CardBody, CardHeader, CardTitle } from "../../components/ui";
import type { SystemInfo } from "../../lib/api";
import { formatBytes, formatUptime } from "./format";

interface SystemDiagnosticsCardProps {
  systemInfo: SystemInfo | null;
}

export const SystemDiagnosticsCard: React.FC<SystemDiagnosticsCardProps> = ({ systemInfo }) => {
  const items = [
    { label: "Bun Runtime", value: systemInfo ? `v${systemInfo.bunVersion}` : "..." },
    { label: "Memory (RSS)", value: `${systemInfo?.memory?.rssMb || 0} MB` },
    {
      label: "Database Size",
      value: systemInfo ? formatBytes(systemInfo.dbSizeBytes) : "...",
    },
    { label: "Uptime", value: systemInfo ? formatUptime(systemInfo.uptimeSeconds) : "..." },
  ];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-fg-subtle" />
          <CardTitle>Runtime Diagnostics</CardTitle>
        </div>
      </CardHeader>
      <CardBody>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4 lg:grid-cols-2">
          {items.map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-micro font-medium uppercase tracking-wider text-fg-subtle">
                {item.label}
              </dt>
              <dd className="mt-1 truncate font-mono text-body-sm tabular-nums text-fg">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </CardBody>
    </Card>
  );
};
