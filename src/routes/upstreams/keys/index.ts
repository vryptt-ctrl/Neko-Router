import { Elysia } from "elysia";
import { upstreamKeyPoolRoutes } from "./pool";
import { upstreamKeyTestRoutes } from "./test";

export const upstreamKeyRoutes = new Elysia().use(upstreamKeyPoolRoutes).use(upstreamKeyTestRoutes);
