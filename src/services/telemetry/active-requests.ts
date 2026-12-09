export interface ActiveRequest {
  id: string;
  clientKeyId?: string | null;
  upstreamKeyId?: string | null;
  provider: string;
  model: string;
  startedAt: number;
  lastActivityAt?: number;
}

export const activeRequestsMap = new Map<string, ActiveRequest>();
const recentActivityMap = new Map<string, number>();

// Inactivity threshold: if no activity received for 20s, evict stale request
const MAX_INACTIVITY_MS = 20 * 1000;
// Absolute maximum request lifetime: 180s (3 minutes)
const MAX_TOTAL_LIFETIME_MS = 180 * 1000;

export function registerActiveRequest(req: ActiveRequest): (() => void) & {
  touch: () => void;
  finish: () => void;
  setUpstream: (upstreamKeyId?: string | null) => void;
} {
  const item: ActiveRequest = {
    ...req,
    lastActivityAt: Date.now(),
  };
  activeRequestsMap.set(req.id, item);
  if (item.upstreamKeyId) {
    recentActivityMap.set(item.upstreamKeyId, Date.now());
  }

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    activeRequestsMap.delete(req.id);
    if (item.upstreamKeyId) {
      recentActivityMap.set(item.upstreamKeyId, Date.now());
    }
  };

  const touch = () => {
    if (finished) return;
    item.lastActivityAt = Date.now();
    if (item.upstreamKeyId) {
      recentActivityMap.set(item.upstreamKeyId, Date.now());
    }
  };

  // Re-point the in-flight request to the provider actually being used. This keeps
  // failover accurate: only the real upstream lights up, the abandoned one is cleared.
  const setUpstream = (upstreamKeyId?: string | null) => {
    if (finished) return;
    const next = upstreamKeyId ?? null;
    if (item.upstreamKeyId && item.upstreamKeyId !== next) {
      recentActivityMap.delete(item.upstreamKeyId);
    }
    item.upstreamKeyId = next;
    if (next) {
      recentActivityMap.set(next, Date.now());
    }
  };

  const fn = finish as any;
  fn.finish = finish;
  fn.touch = touch;
  fn.setUpstream = setUpstream;
  return fn;
}

export function getActiveUpstreamIds(): string[] {
  const now = Date.now();
  const activeIds = new Set<string>();

  // In-flight active requests with auto-pruning of stale/abandoned requests
  for (const [id, req] of activeRequestsMap.entries()) {
    const lastActive = req.lastActivityAt || req.startedAt;
    const isInactive = now - lastActive > MAX_INACTIVITY_MS;
    const isExceededMaxTime = now - req.startedAt > MAX_TOTAL_LIFETIME_MS;

    if (isInactive || isExceededMaxTime) {
      // Auto-evict orphaned or dead in-flight request
      activeRequestsMap.delete(id);
    } else if (req.upstreamKeyId) {
      activeIds.add(req.upstreamKeyId);
    }
  }

  // Requests active in the last 1500ms (for fluid visual persistence on short requests)
  for (const [upId, time] of recentActivityMap.entries()) {
    if (now - time < 1500) {
      activeIds.add(upId);
    } else {
      recentActivityMap.delete(upId);
    }
  }

  return Array.from(activeIds);
}
