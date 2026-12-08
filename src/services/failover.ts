// Upstream failover policy: which providers/keys to try, in what order, and
// which upstream errors are worth retrying on a different key.

// Maximum number of upstream keys tried before giving up and returning the error.
export const FAILOVER_MAX_ATTEMPTS = 5;

// Maximum number of upstream providers tried (each with its own key failover).
export const FAILOVER_MAX_PROVIDERS = 3;

// Status codes that may be recovered by switching to another key of the same
// provider. Deterministic client errors (400, 404, 413, 422, etc.) are NOT
// retried because rotating keys would produce the exact same failure while
// wasting attempts.
export const RETRYABLE_UPSTREAM_STATUSES = new Set([
  401, 402, 403, 408, 409, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523,
  524, 529,
]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_UPSTREAM_STATUSES.has(status);
}

// Builds the ordered list of keys to attempt: the round-robin primary key first,
// then the remaining active keys shuffled randomly (max `maxAttempts` total).
export function buildFailoverKeyCandidates(
  primaryKey: string,
  entries: { key: string }[],
  maxAttempts = FAILOVER_MAX_ATTEMPTS
): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const entry of entries) {
    const value = (entry.key || "").trim();
    if (value.length > 0 && !seen.has(value)) {
      seen.add(value);
      unique.push(value);
    }
  }

  const primary = (primaryKey || "").trim();
  if (unique.length === 0) return [primary];
  if (unique.length === 1) return [unique[0]!];

  const candidates: string[] = [];
  if (primary.length > 0) candidates.push(primary);

  const others = unique.filter((key) => key !== primary);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = others[i]!;
    others[i] = others[j]!;
    others[j] = tmp;
  }

  for (const key of others) {
    if (candidates.length >= maxAttempts) break;
    candidates.push(key);
  }

  return candidates.slice(0, maxAttempts);
}
