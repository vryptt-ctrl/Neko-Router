import { LayoutGrid, Plus, Search, Table } from "lucide-react";
import type React from "react";
import { Button, Input, PageHeader, Toolbar } from "../../components/ui";

interface ProviderHeaderProps {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  viewMode: "grid" | "table";
  setViewMode: (mode: "grid" | "table") => void;
  openCreateModal: (target: "openai" | "anthropic") => void;
}

const VIEW_OPTIONS = [
  { mode: "grid" as const, label: "Card grid view", icon: LayoutGrid },
  { mode: "table" as const, label: "Table view", icon: Table },
];

export const ProviderHeader: React.FC<ProviderHeaderProps> = ({
  searchQuery,
  setSearchQuery,
  viewMode,
  setViewMode,
  openCreateModal,
}) => (
  <PageHeader
    title="Upstream Providers"
    description="Manage AI provider connections, multi-key pools, compatible proxies, and round-robin routing."
    actions={
      <>
        <Button type="button" variant="secondary" onClick={() => openCreateModal("anthropic")}>
          <Plus className="h-3.5 w-3.5" />
          <span className="sm:hidden">Add Anthropic</span>
          <span className="hidden sm:inline">Add Anthropic Compatible</span>
        </Button>
        <Button type="button" variant="primary" onClick={() => openCreateModal("openai")}>
          <Plus className="h-3.5 w-3.5" />
          <span className="sm:hidden">Add OpenAI</span>
          <span className="hidden sm:inline">Add OpenAI Compatible</span>
        </Button>
      </>
    }
  >
    <Toolbar
      left={
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-fg-subtle" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search providers..."
            aria-label="Search providers"
            className="w-48 pl-8 sm:w-56"
          />
        </div>
      }
      right={
        <div className="flex items-center rounded-control border border-line bg-surface-2 p-0.5">
          {VIEW_OPTIONS.map(({ mode, label, icon: Icon }) => {
            const active = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-label={label}
                aria-pressed={active}
                title={label}
                onClick={() => setViewMode(mode)}
                className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-control transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 ${
                  active
                    ? "bg-surface-3 text-fg"
                    : "text-fg-subtle hover:bg-surface-3 hover:text-fg"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}
        </div>
      }
    />
  </PageHeader>
);
