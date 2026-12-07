import { Elysia, t } from "elysia";
import { jwt } from "@elysiajs/jwt";
import {
  getJwtSecret,
  getTurnstileConfig,
  verifyTurnstileToken,
  hasAnyUser,
  createUser,
  findUserByUsername,
  findUserById,
  verifyUserPassword,
  updateUserPassword,
  touchLastLogin,
  bumpTokenVersion,
  toPublicUser,
  isLoginRateLimited,
  recordLoginFailure,
  clearLoginFailures,
  getValidInvite,
  claimInvite,
  finalizeInvite,
  releaseInvite,
  type UserRole,
} from "../services/auth";
import type { User } from "../db/schema";

const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

function isSecureRequest(headers: Record<string, any>, url?: string): boolean {
  const forwarded = headers["x-forwarded-proto"];
  if (typeof forwarded === "string") {
    const proto = forwarded.split(",")[0]?.trim().toLowerCase();
    if (proto === "https") return true;
  }
  try {
    return Boolean(url && new URL(url).protocol === "https:");
  } catch (e) {
    return false;
  }
}

function setSessionCookie(cookie: any, token: string, secure = false) {
  cookie.session?.set({
    value: token,
    httpOnly: true,
    secure,
    maxAge: SESSION_MAX_AGE,
    path: "/",
    sameSite: "lax",
  });
}

async function getSessionUser(cookie: any, jwt: any): Promise<User | null> {
  const session = cookie?.session;
  if (!session?.value) return null;

  try {
    const payload = (await jwt.verify(session.value as string)) as
      | { sub?: string; tv?: number }
      | false;
    if (!payload || !payload.sub) return null;

    const user = findUserById(payload.sub);
    if (!user || !user.isActive) return null;
    if (Number(payload.tv) !== Number(user.tokenVersion)) return null;

    return user;
  } catch (e) {
    return null;
  }
}

function clientIp(headers: Record<string, any>): string | undefined {
  return (
    headers["cf-connecting-ip"] ||
    (typeof headers["x-forwarded-for"] === "string"
      ? headers["x-forwarded-for"].split(",")[0]?.trim()
      : undefined) ||
    headers["x-real-ip"]
  );
}

export const authRoutes = new Elysia({ prefix: "/api/auth" })
  .use(
    jwt({
      name: "jwt",
      secret: getJwtSecret(),
      exp: "7d",
    })
  )
  .get("/status", async ({ cookie, jwt }) => {
    const user = await getSessionUser(cookie, jwt);
    const { siteKey, enabled } = getTurnstileConfig();

    return {
      setupRequired: !hasAnyUser(),
      setupTokenRequired: Boolean((process.env.SETUP_TOKEN || "").trim()),
      authenticated: Boolean(user),
      user: user ? toPublicUser(user) : null,
      turnstileEnabled: enabled,
      turnstileSiteKey: enabled ? siteKey : "",
    };
  })
  .post(
    "/setup",
    async ({ body, cookie, jwt, set, headers }) => {
      if (hasAnyUser()) {
        set.status = 403;
        return { success: false, message: "Setup has already been completed" };
      }

      const setupRateKey = `setup:${clientIp(headers as Record<string, any>) || "unknown"}`;
      if (isLoginRateLimited(setupRateKey, 5, 10 * 60 * 1000)) {
        set.status = 429;
        return { success: false, message: "Too many setup attempts" };
      }

      const requiredSetupToken = (process.env.SETUP_TOKEN || "").trim();
      if (requiredSetupToken && body.setupToken !== requiredSetupToken) {
        recordLoginFailure(setupRateKey);
        set.status = 403;
        return { success: false, message: "Invalid setup token" };
      }

      const result = await createUser({
        username: body.username,
        password: body.password,
        role: "owner",
        onlyIfNoUsers: true,
      });

      if (!result.user) {
        recordLoginFailure(setupRateKey);
        set.status = 403;
        return { success: false, message: result.error || "Failed to create owner" };
      }

      clearLoginFailures(setupRateKey);

      const user = result.user;
      const token = await jwt.sign({
        sub: user.id,
        role: user.role,
        tv: user.tokenVersion,
      });
      setSessionCookie(cookie, token, isSecureRequest(headers as Record<string, any>));

      return { success: true, token, user: toPublicUser(user) };
    },
    {
      body: t.Object({
        username: t.String({ minLength: 3 }),
        password: t.String({ minLength: 8 }),
        setupToken: t.Optional(t.String()),
      }),
    }
  )
  .post(
    "/register",
    async ({ body, cookie, jwt, set, headers }) => {
      const registerRateKey = `register:${clientIp(headers as Record<string, any>) || "unknown"}`;
      if (isLoginRateLimited(registerRateKey, 10, 10 * 60 * 1000)) {
        set.status = 429;
        return { success: false, message: "Too many registration attempts" };
      }

      const invite = getValidInvite(body.inviteCode);
      if (!invite) {
        recordLoginFailure(registerRateKey);
        set.status = 400;
        return {
          success: false,
          message: "Invalid, expired, or already used invite code",
        };
      }

      const claimId = `pending_${crypto.randomUUID()}`;
      if (!claimInvite(invite.id, claimId)) {
        recordLoginFailure(registerRateKey);
        set.status = 400;
        return {
          success: false,
          message: "Invalid, expired, or already used invite code",
        };
      }

      const result = await createUser({
        username: body.username,
        password: body.password,
        role: invite.role as UserRole,
      });

      if (!result.user) {
        releaseInvite(invite.id);
        recordLoginFailure(registerRateKey);
        set.status = 400;
        return { success: false, message: result.error || "Failed to create account" };
      }

      const user = result.user;
      finalizeInvite(invite.id, user.id);
      clearLoginFailures(registerRateKey);

      const token = await jwt.sign({
        sub: user.id,
        role: user.role,
        tv: user.tokenVersion,
      });
      setSessionCookie(cookie, token, isSecureRequest(headers as Record<string, any>));

      return { success: true, token, user: toPublicUser(user) };
    },
    {
      body: t.Object({
        inviteCode: t.String({ minLength: 1 }),
        username: t.String({ minLength: 3 }),
        password: t.String({ minLength: 8 }),
      }),
    }
  )
  .post(
    "/login",
    async ({ body, cookie, jwt, set, headers }) => {
      const { username, password, turnstileToken } = body;

      const { enabled } = getTurnstileConfig();
      if (enabled) {
        const turnstileCheck = await verifyTurnstileToken(
          turnstileToken || "",
          clientIp(headers as Record<string, any>)
        );
        if (!turnstileCheck.success) {
          set.status = 403;
          return {
            success: false,
            message: turnstileCheck.error || "Turnstile verification failed",
          };
        }
      }

      const ip = clientIp(headers as Record<string, any>) || "unknown";
      const rateKey = `${ip}:${(username || "").trim().toLowerCase()}`;
      const ipRateKey = `ip:${ip}`;

      if (isLoginRateLimited(rateKey) || isLoginRateLimited(ipRateKey)) {
        set.status = 429;
        return {
          success: false,
          message: "Too many login attempts. Please try again later.",
        };
      }

      const user = findUserByUsername(username);
      const valid =
        user && user.isActive
          ? await verifyUserPassword(user, password)
          : false;

      if (!user || !valid) {
        recordLoginFailure(rateKey);
        recordLoginFailure(ipRateKey);
        set.status = 401;
        return { success: false, message: "Invalid username or password" };
      }

      clearLoginFailures(rateKey);
      clearLoginFailures(ipRateKey);
      touchLastLogin(user.id);

      const token = await jwt.sign({
        sub: user.id,
        role: user.role,
        tv: user.tokenVersion,
      });
      setSessionCookie(cookie, token, isSecureRequest(headers as Record<string, any>));

      return { success: true, token, user: toPublicUser(user) };
    },
    {
      body: t.Object({
        username: t.String({ minLength: 1 }),
        password: t.String({ minLength: 1 }),
        turnstileToken: t.Optional(t.String()),
      }),
    }
  )
  .get("/me", async ({ cookie, jwt, set }) => {
    const user = await getSessionUser(cookie, jwt);
    if (!user) {
      set.status = 401;
      return { success: false, message: "Unauthorized" };
    }
    return { success: true, user: toPublicUser(user) };
  })
  .post(
    "/change-password",
    async ({ body, cookie, jwt, set, headers }) => {
      const user = await getSessionUser(cookie, jwt);
      if (!user) {
        set.status = 401;
        return { success: false, message: "Unauthorized" };
      }

      const validCurrent = await verifyUserPassword(user, body.currentPassword);
      if (!validCurrent) {
        set.status = 400;
        return { success: false, message: "Current password is incorrect" };
      }

      const result = await updateUserPassword(user.id, body.newPassword);
      if (!result.success) {
        set.status = 400;
        return { success: false, message: result.error };
      }

      const updated = findUserById(user.id)!;
      const token = await jwt.sign({
        sub: updated.id,
        role: updated.role,
        tv: updated.tokenVersion,
      });
      setSessionCookie(cookie, token, isSecureRequest(headers as Record<string, any>));

      return { success: true, message: "Password updated successfully", token };
    },
    {
      body: t.Object({
        currentPassword: t.String({ minLength: 1 }),
        newPassword: t.String({ minLength: 8 }),
      }),
    }
  )
  .post("/logout-all", async ({ cookie, jwt, set }) => {
    const user = await getSessionUser(cookie, jwt);
    if (!user) {
      set.status = 401;
      return { success: false, message: "Unauthorized" };
    }

    bumpTokenVersion(user.id);
    cookie.session?.remove();
    return { success: true, message: "Signed out from all devices" };
  })
  .post("/logout", ({ cookie }) => {
    cookie.session?.remove();
    return { success: true };
  });
