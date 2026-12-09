import type { Migration } from "../migrate";
import { migration001Baseline } from "./001-baseline";
import { migration002LegacyColumns } from "./002-legacy-columns";
import { migration003Indexes } from "./003-indexes";
import { migration004ModelAliases } from "./004-model-aliases";

// Ordered list of migrations. Append new entries; never reorder or edit an
// already-released migration.
export const migrations: Migration[] = [
  migration001Baseline,
  migration002LegacyColumns,
  migration003Indexes,
  migration004ModelAliases,
];
