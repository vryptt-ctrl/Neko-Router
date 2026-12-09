import { Layers, LayoutGrid, Plus, Search, Table } from "lucide-react";
import type React from "react";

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
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search providers..."
          className="pl-8 pr-3 py-1.5 rounded-md skeuo-inset text-xs text-fg focus:outline-none focus:ring-1 focus:ring-ring w-40 sm:w-48"
        />
      </div>

      {/* View Toggle */}
      <div className="flex items-center rounded-md border border-line p-0.5 bg-surface-2">
        <button
          type="button"
          onClick={() => setViewMode("grid")}
          className={`p-1.5 rounded text-xs cursor-pointer ${viewMode === "grid" ? "bg-surface-3 text-fg shadow-xs" : "text-fg-subtle hover:text-fg"}`}
          title="Card Grid View (9Router style)"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setViewMode("table")}
          className={`p-1.5 rounded text-xs cursor-pointer ${viewMode === "table" ? "bg-surface-3 text-fg shadow-xs" : "text-fg-subtle hover:text-fg"}`}
          title="Table View"
        >
          <Table className="w-3.5 h-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => openCreateModal("anthropic")}
        className="skeuo-btn px-3 py-1.5 rounded-md text-xs font-semibold text-warning-fg hover:border-warning-border inline-flex items-center space-x-1.5 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Anthropic Compatible</span>
      </button>

      <button
        type="button"
        onClick={() => openCreateModal("openai")}
        className="skeuo-btn-primary px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add OpenAI Compatible</span>
      </button>
    </div>
  </div>
);
