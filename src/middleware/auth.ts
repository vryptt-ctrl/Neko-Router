import { Elysia } from "elysia";
import { jwt } from "@elysiajs/jwt";
import { getJwtSecret, validateApiKey, findUserById } from "../services/auth";
import type { ApiKey, User } from "../db/schema";

export const authMiddleware = new Elysia({ name: "auth-guard" })
  .use(
    jwt({
      name: "jwt",
      secret: getJwtSecret(),
    })
  )
  .derive({ as: "scoped" }, async ({ request, cookie, jwt }) => {
    let isAdmin = false;
    let apiKey: ApiKey | null = null;
    let currentUser: User | null = null;

    const resolveUserToken = async (token: string): Promise<User | null> => {
      try {
        const payload = (await jwt.verify(token)) as
          | { sub?: string; role?: string; tv?: number }
          | false;
        if (!payload || !payload.sub) return null;
        const user = findUserById(payload.sub);
        if (
          user &&
          user.isActive &&
          Number(payload.tv) === Number(user.tokenVersion)
        ) {
          return user;
        }
      } catch (e) {
        // Invalid/expired token
      }
      return null;
    };

    // 1. Check HTTP-only session cookie for logged-in web UI
    const sessionCookie = cookie?.session;
    if (sessionCookie?.value) {
      currentUser = await resolveUserToken(sessionCookie.value as string);
      if (currentUser) isAdmin = true;
    }

    // 2. Check Authorization Header (Bearer token for admin JWT or nr-api-... key)
    const authHeader = request.headers.get("Authorization");
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();

      if (!isAdmin) {
        currentUser = await resolveUserToken(token);
        if (currentUser) isAdmin = true;
      }

      // If not admin JWT, check if it's a Router Integration API Key (nr-api-...)
      if (!isAdmin) {
        apiKey = await validateApiKey(token);
      }
    }

    // 3. Check x-api-key or x-router-key Header
    const xApiKey =
      request.headers.get("x-api-key") || request.headers.get("x-router-key");
    if (xApiKey && !apiKey && !isAdmin) {
      apiKey = await validateApiKey(xApiKey.trim());
    }

    return {
      isAdmin,
      isOwner: currentUser?.role === "owner",
      currentUser,
      apiKey,
      isAuthorized: isAdmin || !!apiKey,
    };
  });
