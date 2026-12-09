import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { env } from "../config/env";
import { db, sqlite } from "../db";
import {
  type ApiKey,
  apiKeys,
  type ClientKey,
  clientKeys,
  type Invite,
  invites,
  type User,
  users,
} from "../db/schema";

let processJwtFallback: string | null = null;

export function getJwtSecret(): string {
  try {
    const row = sqlite.query("SELECT value FROM settings WHERE key = 'jwt_secret'").get() as {
      value: string;
    } | null;
    if (row?.value) return row.value;
  } catch (_e) {
    // Fall through to env/random below.
  }

  const envSecret = env.jwtSecret;
  if (envSecret.length >= 32 && !envSecret.toLowerCase().includes("change-me")) {
    return envSecret;
  }

  // Fail safe: never fall back to a known constant secret. Keep one random
  // value per process so middleware and routes stay in sync.
  if (!processJwtFallback) processJwtFallback = randomBytes(32).toString("hex");
  return processJwtFallback;
}

export type UserRole = "owner" | "admin";

export interface PublicUser {
  id: string;
  username: string;
  role: UserRole;
  isActive: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role as UserRole,
    isActive: Boolean(user.isActive),
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

function normalizeUsername(username: string): string {
  return (username || "").trim().toLowerCase();
}

export function hasAnyUser(): boolean {
  try {
    const row = sqlite.query("SELECT COUNT(*) AS count FROM users").get() as {
      count: number;
    };
    return Number(row?.count || 0) > 0;
  } catch (_e) {
    return false;
  }
}

export function countOwners(): number {
  try {
    const row = sqlite
      .query("SELECT COUNT(*) AS count FROM users WHERE role = 'owner' AND is_active = 1")
      .get() as { count: number };
    return Number(row?.count || 0);
  } catch (_e) {
    return 0;
  }
}

export function findUserByUsername(username: string): User | null {
  const normalized = normalizeUsername(username);
  if (!normalized) return null;
  return db.select().from(users).where(eq(users.username, normalized)).get() ?? null;
}

export function findUserById(id: string): User | null {
  if (!id) return null;
  return db.select().from(users).where(eq(users.id, id)).get() ?? null;
}

export function listUsers(): User[] {
  return db.select().from(users).orderBy(desc(users.createdAt)).all();
}

export async function createUser(input: {
  username: string;
  password: string;
  role: UserRole;
  onlyIfNoUsers?: boolean;
}): Promise<{ user?: User; error?: string }> {
  const username = normalizeUsername(input.username);

  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    return {
      error:
        "Username must be 3-32 characters and contain only letters, numbers, dots, dashes or underscores",
    };
  }

  if (!input.password || input.password.length < 8) {
    return { error: "Password must be at least 8 characters" };
  }

  if (findUserByUsername(username)) {
    return { error: "Username is already taken" };
  }

  const passwordHash = await Bun.password.hash(input.password, {
    algorithm: "bcrypt",
    cost: 10,
  });

  // Re-check after the async hash. Check + insert below run synchronously, so
  // only one first-owner setup can win even with concurrent requests.
  if (input.onlyIfNoUsers && hasAnyUser()) {
    return { error: "Setup has already been completed" };
  }

  const user: User = {
    id: `usr_${crypto.randomUUID()}`,
    username,
    passwordHash,
    role: input.role,
    isActive: 1,
    tokenVersion: 0,
    createdAt: Date.now(),
    lastLoginAt: null,
  };

  db.insert(users).values(user).run();
  return { user };
}

export async function verifyUserPassword(user: User, password: string): Promise<boolean> {
  if (!user?.passwordHash || !password) return false;
  try {
    return await Bun.password.verify(password, user.passwordHash);
  } catch (e) {
    console.error("Error verifying user password:", e);
    return false;
  }
}

export async function updateUserPassword(
  userId: string,
  newPassword: string,
): Promise<{ success: boolean; error?: string }> {
  if (!newPassword || newPassword.length < 8) {
    return { success: false, error: "Password must be at least 8 characters" };
  }

  const user = findUserById(userId);
  if (!user) return { success: false, error: "User not found" };

  const passwordHash = await Bun.password.hash(newPassword, {
    algorithm: "bcrypt",
    cost: 10,
  });

  db.update(users)
    .set({ passwordHash, tokenVersion: user.tokenVersion + 1 })
    .where(eq(users.id, userId))
    .run();

  return { success: true };
}

export function touchLastLogin(userId: string): void {
  try {
    db.update(users).set({ lastLoginAt: Date.now() }).where(eq(users.id, userId)).run();
  } catch (_e) {}
}

export function bumpTokenVersion(userId: string): void {
  const user = findUserById(userId);
  if (!user) return;
  db.update(users)
    .set({ tokenVersion: user.tokenVersion + 1 })
    .where(eq(users.id, userId))
    .run();
}

export function updateUser(userId: string, patch: { role?: UserRole; isActive?: boolean }): void {
  const user = findUserById(userId);
  if (!user) return;

  const nextRole = patch.role ?? (user.role as UserRole);
  const nextActive = patch.isActive === undefined ? user.isActive : patch.isActive ? 1 : 0;

  const invalidate = nextRole !== user.role || nextActive !== user.isActive;

  db.update(users)
    .set({
      role: nextRole,
      isActive: nextActive,
      ...(invalidate ? { tokenVersion: user.tokenVersion + 1 } : {}),
    })
    .where(eq(users.id, userId))
    .run();
}

export function deleteUser(userId: string): void {
  db.delete(users).where(eq(users.id, userId)).run();
}

// ---------------------------------------------------------------------------
// Invite codes
// ---------------------------------------------------------------------------

export function hashInviteCode(code: string): string {
  return createHash("sha256").update(code.trim()).digest("hex");
}

export function createInvite(
  createdBy: string,
  role: UserRole = "admin",
  expiresInHours = 48,
): { code: string; invite: Invite } {
  const code = randomBytes(32).toString("base64url");
  const invite: Invite = {
    id: `inv_${crypto.randomUUID()}`,
    codeHash: hashInviteCode(code),
    role,
    createdBy,
    expiresAt: Date.now() + Math.max(1, expiresInHours) * 60 * 60 * 1000,
    usedBy: null,
    usedAt: null,
    createdAt: Date.now(),
  };

  db.insert(invites).values(invite).run();
  return { code, invite };
}

export function getValidInvite(code: string): Invite | null {
  if (!code?.trim()) return null;
  const invite = db
    .select()
    .from(invites)
    .where(eq(invites.codeHash, hashInviteCode(code)))
    .get();

  if (!invite) return null;
  if (invite.usedAt || invite.usedBy) return null;
  if (invite.expiresAt <= Date.now()) return null;

  return invite;
}

/**
 * Atomically claims an unused invite. Returns true only for the request that
 * won the claim, preventing concurrent double-use.
 */
export function claimInvite(inviteId: string, claimId: string): boolean {
  const result = sqlite.run(
    "UPDATE invites SET used_by = ?, used_at = ? WHERE id = ? AND used_by IS NULL AND used_at IS NULL",
    [claimId, Date.now(), inviteId],
  );
  return Number(result.changes) === 1;
}

export function finalizeInvite(inviteId: string, userId: string): void {
  sqlite.run("UPDATE invites SET used_by = ? WHERE id = ?", [userId, inviteId]);
}

export function releaseInvite(inviteId: string): void {
  sqlite.run("UPDATE invites SET used_by = NULL, used_at = NULL WHERE id = ?", [inviteId]);
}

export function listInvites(): Invite[] {
  return db.select().from(invites).orderBy(desc(invites.createdAt)).all();
}

export function revokeInvite(inviteId: string): void {
  db.delete(invites).where(eq(invites.id, inviteId)).run();
}

// ---------------------------------------------------------------------------
// Login rate limiting (in-memory, per IP + username)
// ---------------------------------------------------------------------------

const loginAttempts = new Map<string, number[]>();

export function isLoginRateLimited(
  key: string,
  maxAttempts = 10,
  windowMs = 5 * 60 * 1000,
): boolean {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((t) => t > now - windowMs);
  // Drop the entry entirely once the window is empty so the map cannot grow
  // forever from one-off keys (IP + username).
  if (recent.length === 0) {
    loginAttempts.delete(key);
  } else {
    loginAttempts.set(key, recent);
  }
  return recent.length >= maxAttempts;
}

export function recordLoginFailure(key: string): void {
  const attempts = loginAttempts.get(key) || [];
  attempts.push(Date.now());
  loginAttempts.set(key, attempts);
}

export function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

export function getTurnstileConfig(): {
  siteKey: string;
  secretKey: string;
  enabled: boolean;
} {
  let siteKey = env.turnstileSiteKey;
  let secretKey = env.turnstileSecretKey;

  try {
    const siteRow = sqlite
      .query("SELECT value FROM settings WHERE key = 'turnstile_site_key'")
      .get() as { value: string } | null;
    if (siteRow?.value) siteKey = siteRow.value;

    const secretRow = sqlite
      .query("SELECT value FROM settings WHERE key = 'turnstile_secret_key'")
      .get() as { value: string } | null;
    if (secretRow?.value) secretKey = secretRow.value;
  } catch (_e) {
    // ignore
  }

  const enabled = Boolean(siteKey.trim() && secretKey.trim());
  return { siteKey: siteKey.trim(), secretKey: secretKey.trim(), enabled };
}

export async function verifyTurnstileToken(
  token: string,
  remoteIp?: string,
): Promise<{ success: boolean; error?: string }> {
  const { secretKey, enabled } = getTurnstileConfig();
  if (!enabled) {
    return { success: true };
  }

  if (!token?.trim()) {
    return {
      success: false,
      error: "Cloudflare Turnstile verification is required",
    };
  }

  try {
    const formData = new URLSearchParams();
    formData.append("secret", secretKey);
    formData.append("response", token.trim());
    if (remoteIp) {
      formData.append("remoteip", remoteIp);
    }

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    const data = (await res.json()) as {
      success: boolean;
      "error-codes"?: string[];
    };

    if (data.success) {
      return { success: true };
    }

    console.warn("Turnstile siteverify failed:", data["error-codes"]);
    return {
      success: false,
      error: `Turnstile verification failed (${data["error-codes"]?.join(", ") || "invalid"})`,
    };
  } catch (e: any) {
    console.error("Turnstile request failed:", e);
    return {
      success: false,
      error: "Failed to connect to Cloudflare Turnstile service",
    };
  }
}

export async function validateApiKey(providedKey: string): Promise<ApiKey | null> {
  if (!providedKey) return null;
  const keyRecord = db.select().from(apiKeys).where(eq(apiKeys.key, providedKey)).get();

  if (!keyRecord?.isActive) {
    return null;
  }

  try {
    db.update(apiKeys).set({ lastUsedAt: Date.now() }).where(eq(apiKeys.id, keyRecord.id)).run();
  } catch (_e) {}

  return keyRecord;
}

export async function validateClientKey(providedKey: string): Promise<ClientKey | null> {
  if (!providedKey) return null;
  const keyRecord = db.select().from(clientKeys).where(eq(clientKeys.key, providedKey)).get();

  if (keyRecord?.isActive) {
    // Update lastUsedAt asynchronously
    try {
      db.update(clientKeys)
        .set({ lastUsedAt: Date.now() })
        .where(eq(clientKeys.id, keyRecord.id))
        .run();
    } catch (_e) {}
    return keyRecord;
  }

  // Only real, active client keys are accepted. Upstream keys or arbitrary
  // values must never authenticate a request, even in follow-upstream mode.
  return null;
}

export function incrementClientKeyTokens(clientKeyId: string, tokens: number): void {
  try {
    sqlite.run("UPDATE client_keys SET used_tokens = used_tokens + ? WHERE id = ?", [
      tokens,
      clientKeyId,
    ]);
  } catch (e) {
    console.error("Failed to increment key tokens:", e);
  }
}

// In-memory sliding rate limiter per minute
const rateLimitMap = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_SWEEP_THRESHOLD = 1000;

// Entries for keys that are never used again would otherwise stay forever.
function sweepRateLimitMap(now: number): void {
  if (rateLimitMap.size < RATE_LIMIT_SWEEP_THRESHOLD) return;
  for (const [id, timestamps] of rateLimitMap) {
    const last = timestamps[timestamps.length - 1];
    if (!last || last < now - RATE_LIMIT_WINDOW_MS) rateLimitMap.delete(id);
  }
}

export function checkClientRateLimit(keyId: string, maxPerMinute?: number | null): boolean {
  if (!maxPerMinute || maxPerMinute <= 0) return true;
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  sweepRateLimitMap(now);

  const timestamps = (rateLimitMap.get(keyId) || []).filter((t) => t > windowStart);
  if (timestamps.length >= maxPerMinute) {
    rateLimitMap.set(keyId, timestamps);
    return false;
  }
  timestamps.push(now);
  rateLimitMap.set(keyId, timestamps);
  return true;
}
