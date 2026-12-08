import { Elysia } from "elysia";
import { authMiddleware } from "../../../middleware/auth";

// Shared prefix + auth guard for every upstream key-pool route module.
export const upstreamKeysBase = new Elysia({ prefix: "/api/upstreams" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to upstream keys" };
    }
  });
