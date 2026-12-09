// Public model aliases: a client-facing name that resolves to a real model id
// before upstream selection. Aliases never chain (target must be a real model),
// but resolution still guards against cycles defensively.

import { desc, eq } from "drizzle-orm";
import { db } from "../db";
import { type ModelAlias, modelAliases, upstreamKeys } from "../db/schema";

const ALIAS_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const MAX_RESOLUTION_STEPS = 5;

let cache: Map<string, string> | null = null;

function normalize(value: string | null | undefined): string {
  return (value || "").trim().toLowerCase();
}

export function invalidateModelAliasCache(): void {
  cache = null;
}

function getEnabledAliasMap(): Map<string, string> {
  if (cache) return cache;

  const map = new Map<string, string>();
  try {
    const rows = db.select().from(modelAliases).where(eq(modelAliases.enabled, 1)).all();
    for (const row of rows) {
      map.set(row.alias.toLowerCase(), row.target);
    }
  } catch (_e) {
    // Table may not exist yet during very early boot.
  }
  cache = map;
  return map;
}

/** Translates an alias to its target. Unknown or disabled names pass through. */
export function resolveModelAlias(name: string): string {
  let current = (name || "").trim();
  if (!current) return current;

  const map = getEnabledAliasMap();
  if (map.size === 0) return current;

  const seen = new Set<string>();
  for (let step = 0; step < MAX_RESOLUTION_STEPS; step++) {
    const key = current.toLowerCase();
    if (seen.has(key)) break;
    seen.add(key);

    const next = map.get(key);
    if (!next) break;
    current = next;
  }

  return current;
}

export function listModelAliases(): ModelAlias[] {
  return db.select().from(modelAliases).orderBy(desc(modelAliases.createdAt)).all();
}

export function getModelAlias(alias: string): ModelAlias | null {
  return (
    db
      .select()
      .from(modelAliases)
      .where(eq(modelAliases.alias, normalize(alias)))
      .get() ?? null
  );
}

/** Every model name currently exposed by an active upstream (ids and roots). */
export function collectKnownModelNames(): Set<string> {
  const names = new Set<string>();
  const add = (value?: string | null) => {
    const clean = normalize(value);
    if (!clean) return;
    names.add(clean);
    if (clean.includes("/")) names.add(clean.split("/").slice(1).join("/"));
  };

  const rows = db.select().from(upstreamKeys).where(eq(upstreamKeys.isActive, 1)).all();
  for (const row of rows) {
    add(row.prefix);
    let models: unknown = [];
    try {
      models = row.models ? JSON.parse(row.models) : [];
    } catch (_e) {
      models = [];
    }
    if (Array.isArray(models)) {
      for (const model of models) {
        if (!model || typeof model !== "object") continue;
        const id = (model as { id?: string }).id;
        add(id);
        if (row.prefix && id) add(`${row.prefix}/${id}`);
      }
    }
  }

  for (const row of db.select().from(modelAliases).all()) {
    add(row.alias);
  }

  return names;
}

export interface AliasValidationOptions {
  /** The alias being edited (allowed to keep its own name). */
  ignoreAlias?: string;
}

export function validateModelAlias(
  alias: string,
  target: string,
  options: AliasValidationOptions = {},
): string | null {
  const cleanAlias = normalize(alias);
  const cleanTarget = normalize(target);

  if (!cleanAlias) return "Alias is required";
  if (!ALIAS_PATTERN.test(cleanAlias)) {
    return "Alias must be 2-64 characters: lowercase letters, numbers, dots, dashes or underscores";
  }
  if (!cleanTarget) return "Target model is required";
  if (cleanAlias === cleanTarget) return "Alias and target must differ";

  // No chaining: the target must not be another alias.
  const allAliases = db.select().from(modelAliases).all();
  const otherAliases = new Set(
    allAliases
      .filter((row) => row.alias !== options.ignoreAlias)
      .map((row) => row.alias.toLowerCase()),
  );
  if (otherAliases.has(cleanTarget)) return "Target must be a real model id, not another alias";

  // Do not shadow a real model name.
  if (cleanAlias !== normalize(options.ignoreAlias) && collectKnownModelNames().has(cleanAlias)) {
    return `Alias "${cleanAlias}" collides with an existing model or alias name`;
  }

  return null;
}

export interface UpsertAliasInput {
  alias: string;
  target: string;
  description?: string | null;
  enabled?: boolean;
}

export function upsertModelAlias(input: UpsertAliasInput): {
  success: boolean;
  alias?: ModelAlias;
  error?: string;
} {
  const alias = normalize(input.alias);
  const target = input.target?.trim();
  const existing = getModelAlias(alias);
  const error = validateModelAlias(alias, target, { ignoreAlias: existing?.alias });
  if (error) return { success: false, error };

  const now = Date.now();
  if (existing) {
    db.update(modelAliases)
      .set({
        target,
        description: input.description ?? existing.description,
        enabled: input.enabled === undefined ? existing.enabled : input.enabled ? 1 : 0,
        updatedAt: now,
      })
      .where(eq(modelAliases.alias, alias))
      .run();
  } else {
    db.insert(modelAliases)
      .values({
        alias,
        target,
        description: input.description ?? null,
        enabled: input.enabled === false ? 0 : 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  invalidateModelAliasCache();
  return { success: true, alias: getModelAlias(alias) ?? undefined };
}

export function updateModelAlias(
  alias: string,
  patch: { target?: string; description?: string | null; enabled?: boolean },
): { success: boolean; alias?: ModelAlias; error?: string } {
  const current = getModelAlias(alias);
  if (!current) return { success: false, error: "Alias not found" };

  const nextTarget = patch.target !== undefined ? patch.target : current.target;
  if (patch.target !== undefined) {
    const error = validateModelAlias(current.alias, nextTarget, {
      ignoreAlias: current.alias,
    });
    if (error) return { success: false, error };
  }

  db.update(modelAliases)
    .set({
      ...(patch.target !== undefined ? { target: nextTarget } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled ? 1 : 0 } : {}),
      updatedAt: Date.now(),
    })
    .where(eq(modelAliases.alias, current.alias))
    .run();

  invalidateModelAliasCache();
  return { success: true, alias: getModelAlias(current.alias) ?? undefined };
}

export function deleteModelAlias(alias: string): boolean {
  const existing = getModelAlias(alias);
  if (!existing) return false;
  db.delete(modelAliases).where(eq(modelAliases.alias, existing.alias)).run();
  invalidateModelAliasCache();
  return true;
}

/**
 * Rewrites the public model list so each enabled alias replaces every entry
 * matching its target (by full id or root id). Aliases whose target is not
 * currently visible are skipped.
 */
export function applyModelAliases<T extends { id?: string; root?: string }>(models: T[]): T[] {
  let aliases: ModelAlias[] = [];
  try {
    aliases = db.select().from(modelAliases).where(eq(modelAliases.enabled, 1)).all();
  } catch (_e) {
    return models;
  }
  if (aliases.length === 0) return models;

  const removed = new Set<number>();
  const additions: T[] = [];

  for (const row of aliases) {
    const target = row.target.toLowerCase();
    const matches: T[] = [];
    models.forEach((model, index) => {
      const id = String(model?.id || "").toLowerCase();
      const root = String(model?.root || "").toLowerCase();
      if (id === target || root === target) matches.push(model);
    });

    if (matches.length === 0) continue;

    for (const match of matches) {
      removed.add(models.indexOf(match));
    }

    additions.push({
      ...matches[0]!,
      id: row.alias,
      name: row.alias,
      root: row.target,
      alias_of: row.target,
    } as T);
  }

  if (additions.length === 0) return models;
  return [...models.filter((_, index) => !removed.has(index)), ...additions];
}
