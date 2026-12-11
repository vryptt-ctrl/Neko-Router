export interface AuthUser {
  id: string;
  username: string;
  role: "owner" | "admin";
  isActive: boolean;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface AuthStatus {
  setupRequired: boolean;
  setupTokenRequired?: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  turnstileEnabled?: boolean;
  turnstileSiteKey?: string;
}

export interface InviteItem {
  id: string;
  role: "owner" | "admin";
  createdBy: string;
  createdByName: string | null;
  expiresAt: number;
  usedBy: string | null;
  usedByName: string | null;
  usedAt: number | null;
  createdAt: number;
  status: "active" | "used" | "expired";
}

export interface PlaygroundKeyInfo {
  id: string;
  name: string;
  isActive: boolean;
  rateLimit: number | null;
  tokenLimit: number | null;
  usedTokens: number;
  allowedProviders: string;
  isFollowUpstream: boolean;
}

export interface ApiKeyItem {
  id: string;
  name: string;
  key: string;
  displayKey: string;
  description: string | null;
  isActive: boolean;
  secretKeysCount: number;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface ClientKeyItem {
  id: string;
  apiKeyId?: string | null;
  apiKeyName?: string | null;
  name: string;
  key: string;
  displayKey: string;
  isActive: number;
  rateLimit: number | null;
  tokenLimit: number | null;
  usedTokens: number;
  allowedProviders?: string[];
  roundRobinProviders?: boolean;
  isFollowUpstream?: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  totalRequests: number;
  totalTokens: number;
}

export interface UpstreamModelItem {
  id: string;
  name?: string;
  enabled: boolean;
  vision?: boolean;
  grade?: string;
  modalities?: {
    input?: string[];
    output?: string[];
  };
}

export interface UpstreamKeyEntryItem {
  id: string;
  name: string;
  key?: string;
  maskedKey?: string;
  isActive: boolean;
  createdAt?: number;
  refreshToken?: string;
  expiresAt?: number;
}

export interface UpstreamKeyItem {
  id: string;
  provider: "openai" | "anthropic";
  name: string;
  prefix?: string | null;
  baseUrl: string | null;
  isActive: number;
  roundRobin?: boolean;
  weight: number;
  followUpstream?: boolean;
  createdAt: number;
  updatedAt: number;
  apiKey?: string;
  apiKeys?: string[];
  keyEntries?: UpstreamKeyEntryItem[];
  totalKeysCount?: number;
  activeKeysCount?: number;
  maskedKey: string;
  maskedKeys?: string[];
  models?: UpstreamModelItem[];
  totalModelsCount?: number;
  enabledModelsCount?: number;
}

export interface BandelBangetCardInfo {
  id: string;
  name: string;
  baseUrl: string;
  prefix?: string | null;
  isActive: number;
  followUpstream: boolean;
  mode: "follow_upstream" | "input_key";
  models: UpstreamModelItem[];
  totalModelsCount: number;
  enabledModelsCount: number;
  activeKeysCount: number;
  totalKeysCount: number;
  clientKeysUsingCount?: number;
}

export interface BandelBangetStatusResponse {
  success: boolean;
  cards: {
    followUpstream: BandelBangetCardInfo;
    inputKey: BandelBangetCardInfo;
  };
}

export interface RouterModelSummary24h {
  total_requests: number;
  success_requests: number;
  error_requests: number;
  success_rate: number;
  avg_latency_ms: number;
  min_latency_ms: number;
  max_latency_ms: number;
  avg_tps: number;
  min_tps: number;
  max_tps: number;
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  last_request_at: number | null;
}

export interface RouterModelAllTime {
  total_requests: number;
  success_requests: number;
  success_rate: number;
  avg_latency_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  last_request_at: number | null;
}

export interface RouterModelItem {
  id: string;
  name: string;
  provider: string;
  owned_by: string;
  description: string;
  type: string;
  root: string;
  context_window: number;
  context_source?: "override" | "upstream" | "known" | "default";
  capabilities: Record<string, boolean | undefined>;
  status: "operational" | "degraded" | "offline" | "idle";
  latency_ms: number;
  tps: number;
  summary_24h: RouterModelSummary24h;
  all_time: RouterModelAllTime;
}

export interface RouterModelKeySummary {
  id: string;
  name: string;
  displayKey: string;
  isActive: boolean;
  isFollowUpstream: boolean;
  roundRobinProviders: boolean;
  allowedProviders: string[];
  tokenLimit: number | null;
  usedTokens: number;
  rateLimit: number | null;
}

export interface RouterModelsResponse {
  success: boolean;
  timestamp: number;
  window: string;
  key: RouterModelKeySummary | null;
  stats: {
    total_models: number;
    operational_models: number;
    idle_models: number;
    degraded_models: number;
    offline_models: number;
    requests_24h: number;
    success_rate_24h: number;
    total_tokens_24h: number;
    avg_latency_ms: number;
    avg_tps: number;
  };
  models: RouterModelItem[];
}

export interface TelemetryStats {
  totalRequests: number;
  successRequests: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalCachedTokens: number;
  totalTokens: number;
  avgDurationMs: number;
  estimatedCost?: number;
  modelStats: {
    model: string;
    provider: string;
    requests: number;
    tokens: number;
    promptTokens?: number;
    completionTokens?: number;
    cachedTokens?: number;
    estimatedCost?: number;
  }[];
  activeUpstreamIds?: string[];
  activeRequestsCount?: number;
}

export interface TelemetryLogItem {
  id: string;
  clientKeyId: string | null;
  clientKeyName: string | null;
  upstreamKeyId: string | null;
  provider: string;
  endpoint: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  totalTokens: number;
  statusCode: number;
  durationMs: number;
  isStreaming: number;
  errorMessage: string | null;
  createdAt: number;
}

export interface ToolLogItem {
  id: string;
  clientKeyId: string | null;
  clientKeyName: string | null;
  toolType: "search" | "fetch";
  provider: string | null;
  query: string | null;
  url: string | null;
  statusCode: number;
  durationMs: number;
  resultCount: number;
  contentLength: number;
  errorMessage: string | null;
  createdAt: number;
}

export interface OptimizationSettings {
  cacheEnabled: boolean;
  rtkCompression: boolean;
  cavemanMode: boolean;
  minifyPrompt: boolean;
  cacheTtlSeconds: number;
  httpsOnly: boolean;
  requestTimeoutSeconds: number;
  modelPrefixEnabled: boolean;
  defaultContextWindow: number;
}

export interface SystemInfo {
  version: string;
  bunVersion: string;
  uptimeSeconds: number;
  memory: {
    rssMb: number;
    heapUsedMb: number;
  };
  dbSizeBytes: number;
  dbPath: string;
}

export interface ModelAliasItem {
  alias: string;
  target: string;
  description: string | null;
  enabled: number;
  createdAt: number;
  updatedAt: number;
}

export interface ModelContextOverrideItem {
  pattern: string;
  contextWindow: number;
  maxOutputTokens: number | null;
  updatedAt: number;
}
