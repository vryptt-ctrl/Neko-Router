import { afterEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { modelAliases, upstreamKeys } from "../src/db/schema";
import {
  applyModelAliases,
  deleteModelAlias,
  getModelAlias,
  listModelAliases,
  resolveModelAlias,
  updateModelAlias,
  upsertModelAlias,
  validateModelAlias,
} from "../src/services/model-aliases";

// Test files share one in-memory database per process: clean up so aliases and
// upstreams created here never leak into other suites (e.g. /v1/models tests).
afterEach(() => {
  db.delete(modelAliases).run();
  db.delete(upstreamKeys).where(eq(upstreamKeys.id, "up_alias_test")).run();
});

let seq = 0;
function uniqueAlias(prefix = "alias"): string {
  seq += 1;
  return `${prefix}-${seq}`;
}

describe("resolveModelAlias", () => {
  test("resolves aliases case-insensitively and passes unknown names through", () => {
    const alias = uniqueAlias();
    expect(upsertModelAlias({ alias, target: "gpt-4o" }).success).toBe(true);

    expect(resolveModelAlias(alias)).toBe("gpt-4o");
    expect(resolveModelAlias(alias.toUpperCase())).toBe("gpt-4o");
    expect(resolveModelAlias("not-an-alias")).toBe("not-an-alias");
    expect(resolveModelAlias("")).toBe("");
  });

  test("invalidates the cache when aliases change", () => {
    const alias = uniqueAlias();
    expect(resolveModelAlias(alias)).toBe(alias); // populates the cache

    upsertModelAlias({ alias, target: "deepseek-chat" });
    expect(resolveModelAlias(alias)).toBe("deepseek-chat");
  });

  test("ignores disabled aliases", () => {
    const alias = uniqueAlias();
    upsertModelAlias({ alias, target: "gpt-4o" });
    expect(resolveModelAlias(alias)).toBe("gpt-4o");

    updateModelAlias(alias, { enabled: false });
    expect(resolveModelAlias(alias)).toBe(alias);
  });
});

describe("validateModelAlias", () => {
  test("enforces the alias format", () => {
    expect(validateModelAlias("a", "gpt-4o")).toContain("2-64");
    expect(validateModelAlias("bad alias", "gpt-4o")).toContain("2-64");
    expect(validateModelAlias("", "gpt-4o")).toBe("Alias is required");
    expect(validateModelAlias("ok-name", "")).toBe("Target model is required");
  });

  test("rejects self-references and chained aliases", () => {
    expect(validateModelAlias("same-name", "same-name")).toContain("must differ");

    const first = uniqueAlias();
    upsertModelAlias({ alias: first, target: "gpt-4o" });
    expect(validateModelAlias(uniqueAlias(), first)).toContain("not another alias");
  });

  test("rejects aliases that shadow a real model name", () => {
    db.insert(upstreamKeys)
      .values({
        id: "up_alias_test",
        provider: "openai",
        name: "alias test",
        prefix: "bb",
        apiKey: "sk-test",
        models: JSON.stringify([{ id: "vendor/real-model", enabled: true }]),
        isActive: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
      .run();

    expect(validateModelAlias("real-model", "gpt-4o")).toContain("collides");
    // Slashes are reserved for provider prefixes, so they are rejected as aliases.
    expect(validateModelAlias("bb/real-model", "gpt-4o")).toContain("2-64");
    expect(validateModelAlias("fresh-name", "gpt-4o")).toBeNull();
  });
});

describe("alias CRUD", () => {
  test("upserts, updates and deletes", () => {
    const alias = uniqueAlias();
    const created = upsertModelAlias({ alias, target: "gpt-4o", description: "first" });
    expect(created.success).toBe(true);
    expect(created.alias?.target).toBe("gpt-4o");

    const updated = upsertModelAlias({ alias, target: "gpt-4o-mini" });
    expect(updated.success).toBe(true);
    expect(getModelAlias(alias)?.target).toBe("gpt-4o-mini");
    expect(getModelAlias(alias)?.description).toBe("first");

    expect(updateModelAlias("missing-alias", { enabled: false }).success).toBe(false);
    expect(updateModelAlias(alias, { enabled: false }).success).toBe(true);
    expect(getModelAlias(alias)?.enabled).toBe(0);

    expect(deleteModelAlias(alias)).toBe(true);
    expect(deleteModelAlias(alias)).toBe(false);
    expect(listModelAliases().some((row) => row.alias === alias)).toBe(false);
  });
});

describe("applyModelAliases", () => {
  test("replaces matching entries (by id or root) with the alias", () => {
    const alias = uniqueAlias("glm");
    upsertModelAlias({ alias, target: "glm-flash" });

    const result = applyModelAliases([
      { id: "bb/glm-flash", root: "glm-flash", provider: "bb" },
      { id: "other-model", root: "other-model" },
    ]);

    expect(result.map((m) => m.id)).toEqual(["other-model", alias]);
    expect((result[1] as any).alias_of).toBe("glm-flash");
    expect((result[1] as any).provider).toBe("bb");
  });

  test("leaves the list untouched when the target is not visible", () => {
    const alias = uniqueAlias("missing");
    upsertModelAlias({ alias, target: "model-not-in-list" });

    const models = [{ id: "a", root: "a" }];
    expect(applyModelAliases(models)).toBe(models);
  });

  test("ignores disabled aliases", () => {
    const alias = uniqueAlias("disabled");
    upsertModelAlias({ alias, target: "toggle-model" });
    updateModelAlias(alias, { enabled: false });

    const models = [{ id: "toggle-model", root: "toggle-model" }];
    expect(applyModelAliases(models)).toBe(models);
  });

  test("exposes every alias when several target the same model", () => {
    const target = "shared-model";
    const a = uniqueAlias("shared-a");
    const b = uniqueAlias("shared-b");
    upsertModelAlias({ alias: a, target });
    upsertModelAlias({ alias: b, target });

    const result = applyModelAliases([{ id: target, root: target }]);
    const ids = result.map((m) => m.id);
    expect(ids).toContain(a);
    expect(ids).toContain(b);
    expect(ids).not.toContain(target);
  });
});
