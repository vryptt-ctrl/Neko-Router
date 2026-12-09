import { Elysia } from "elysia";
import { keysCrudRoutes } from "./crud";
import { keysKeyOpsRoutes } from "./key-ops";

// Route order follows the original single-file registration.
export const keysRoutes = new Elysia().use(keysCrudRoutes).use(keysKeyOpsRoutes);
