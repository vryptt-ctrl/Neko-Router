import { Elysia } from "elysia";
import { upstreamCrudRoutes } from "./crud";
import { upstreamKeyRoutes } from "./keys";
import { upstreamModelRoutes } from "./models";
import { upstreamOAuthRoutes } from "./oauth";

// Registration order matters: literal paths such as /generate-alias must be
// registered before parameterized ones such as /:id.
export const upstreamRoutes = new Elysia()
  .use(upstreamOAuthRoutes)
  .use(upstreamCrudRoutes)
  .use(upstreamModelRoutes)
  .use(upstreamKeyRoutes);
