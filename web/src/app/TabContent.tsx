import type React from "react";
import { lazy, memo, Suspense } from "react";
import { Skeleton, SkeletonRows } from "../components/ui/Skeleton";
import type { AuthUser } from "../lib/api";
import { DashboardTab } from "../pages/dashboard/DashboardTab";

/**
 * Tab screens are split into their own chunks so the initial bundle only
 * carries the shell and the dashboard (the default tab). Named exports are
 * preserved by mapping them onto the `default` slot React.lazy expects.
 */
const ClientKeysTab = lazy(() =>
  import("../pages/keys/ClientKeysTab").then((m) => ({ default: m.ClientKeysTab })),
);
const UpstreamKeysTab = lazy(() =>
  import("../pages/providers/UpstreamKeysTab").then((m) => ({ default: m.UpstreamKeysTab })),
);
const ModelsTab = lazy(() =>
  import("../pages/models/ModelsTab").then((m) => ({ default: m.ModelsTab })),
);
const TelemetryTab = lazy(() =>
  import("../pages/telemetry/TelemetryTab").then((m) => ({ default: m.TelemetryTab })),
);
const DatabaseSettingsTab = lazy(() =>
  import("../pages/settings/DatabaseSettingsTab").then((m) => ({ default: m.DatabaseSettingsTab })),
);
const PlaygroundTab = lazy(() =>
  import("../pages/playground/PlaygroundTab").then((m) => ({ default: m.PlaygroundTab })),
);
const AccessTab = lazy(() =>
  import("../pages/access/AccessTab").then((m) => ({ default: m.AccessTab })),
);

/** Lightweight placeholder that mirrors the shape of a tab while it loads. */
const TabFallback: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-live="polite">
    <div className="space-y-2">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-3 w-72" />
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
        <Skeleton key={index} className="h-20" />
      ))}
    </div>
    <SkeletonRows rows={4} />
  </div>
);

interface TabContentProps {
  activeTab: string;
  currentUser?: AuthUser | null;
}

const TabContentImpl: React.FC<TabContentProps> = ({ activeTab, currentUser }) => (
  <Suspense fallback={<TabFallback />}>
    {activeTab === "dashboard" && <DashboardTab />}
    {activeTab === "client-keys" && <ClientKeysTab />}
    {activeTab === "upstream-keys" && <UpstreamKeysTab />}
    {activeTab === "model-list" && <ModelsTab />}
    {activeTab === "telemetry" && <TelemetryTab />}
    {activeTab === "database" && <DatabaseSettingsTab />}
    {activeTab === "playground" && <PlaygroundTab />}
    {activeTab === "access" && currentUser && <AccessTab currentUser={currentUser} />}
  </Suspense>
);

/**
 * Memoized so shell state changes (sidebar open/collapsed) do not re-render the
 * active tab when `activeTab` and `currentUser` are unchanged.
 */
export const TabContent = memo(TabContentImpl);
