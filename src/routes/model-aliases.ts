import { Elysia, t } from "elysia";
import { authMiddleware } from "../middleware/auth";
import {
  deleteModelAlias,
  listModelAliases,
  updateModelAlias,
  upsertModelAlias,
} from "../services/model-aliases";

export const modelAliasesRoutes = new Elysia({ prefix: "/api/model-aliases" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to model aliases" };
    }
  })
  .get("/", () => ({ aliases: listModelAliases() }))
  .post(
    "/",
    ({ body, set }) => {
      const result = upsertModelAlias(body);
      if (!result.success) {
        set.status = 400;
      }
      return result;
    },
    {
      body: t.Object({
        alias: t.String({ minLength: 1 }),
        target: t.String({ minLength: 1 }),
        description: t.Optional(t.Nullable(t.String())),
        enabled: t.Optional(t.Boolean()),
      }),
    },
  )
  .patch(
    "/:alias",
    ({ params: { alias }, body, set }) => {
      const result = updateModelAlias(alias, body);
      if (!result.success) {
        set.status = result.error === "Alias not found" ? 404 : 400;
      }
      return result;
    },
    {
      body: t.Object({
        target: t.Optional(t.String({ minLength: 1 })),
        description: t.Optional(t.Nullable(t.String())),
        enabled: t.Optional(t.Boolean()),
      }),
    },
  )
  .delete("/:alias", ({ params: { alias }, set }) => {
    const deleted = deleteModelAlias(alias);
    if (!deleted) {
      set.status = 404;
      return { success: false, error: "Alias not found" };
    }
    return { success: true };
  });
