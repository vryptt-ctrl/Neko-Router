import { Layers, LayoutGrid, Plus, Search, Table } from "lucide-react";
import type React from "react";
import { Button, IconButton, Input } from "../ui";

interface ProviderHeaderProps {
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  viewMode: "grid" | "table";
  setViewMode: (mode: "grid" | "table") => void;
  openCreateModal: (target: "openai" | "anthropic") => void;
}

export const ProviderHeader: React.FC<ProviderHeaderProps> = ({
  searchQuery,
  setSearchQuery,
  viewMode,
  setViewMode,
  openCreateModal,
}) => (
  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div>
      <div className="flex items-center space-x-2">
        <Layers className="w-5 h-5 text-brand-400" />
        <h2 className="text-xl font-bold tracking-tight text-fg">Providers</h2>
      </div>
      <p className="text-xs text-fg-subtle mt-0.5">
        Manage your AI provider connections, multi-key pools, custom OpenAI/Anthropic proxies, and
        round-robin routing.
      </p>
    </div>

    {/* Action Controls: Search, View Toggle, Add Anthropic, Add OpenAI */}
    <div className="flex flex-wrap items-center gap-2">
      {/* Search Input */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-2.5" />
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search providers..."
          className="w-40 pl-8 sm:w-48"
        />
      </div>

      {/* View Toggle */}
      <div className="flex items-center rounded-md border border-line p-0.5 bg-surface-2">
        <IconButton
          label="Card Grid View (9Router style)"
          icon={<LayoutGrid className="w-3.5 h-3.5" />}
          variant="ghost"
          size="sm"
          onClick={() => setViewMode("grid")}
          className={`p-1.5 rounded text-xs ${viewMode === "grid" ? "bg-surface-3 text-fg shadow-xs" : "text-fg-subtle hover:text-fg"}`}
        />
        <IconButton
          label="Table View"
          icon={<Table className="w-3.5 h-3.5" />}
          variant="ghost"
          size="sm"
          onClick={() => setViewMode("table")}
          className={`p-1.5 rounded text-xs ${viewMode === "table" ? "bg-surface-3 text-fg shadow-xs" : "text-fg-subtle hover:text-fg"}`}
        />
      </div>

      <Button
        type="button"
        variant="secondary"
        onClick={() => openCreateModal("anthropic")}
        className="text-warning-fg hover:border-warning-border"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Anthropic Compatible</span>
      </Button>

      <Button type="button" variant="primary" onClick={() => openCreateModal("openai")}>
        <Plus className="w-3.5 h-3.5" />
        <span>Add OpenAI Compatible</span>
      </Button>
    </div>
  </div>
);
