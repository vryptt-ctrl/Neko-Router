import * as cheerio from "cheerio";
import { search as duckDuckScrapeSearch, SafeSearchType } from "duck-duck-scrape";
import { BROWSER_UA, fetchWithTimeout } from "./shared";
import type { WebSearchResponse, WebSearchResult } from "./types";

const LYNX_UA = "Lynx/2.8.9rel.1 libwww-FM/2.14 SSL-MM/1.4.1 OpenSSL/1.0.2k-fips";

function unwrapDuckDuckGoUrl(href?: string): string | null {
  if (!href) return null;
  try {
    const parsed = new URL(href, "https://duckduckgo.com");
    const realUrl = parsed.searchParams.get("uddg");
    if (realUrl) return decodeURIComponent(realUrl);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch (_e) {
    return null;
  }
  return null;
}

const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 200;

interface SearchCacheEntry {
  expiresAt: number;
  provider: string;
  results: WebSearchResult[];
}

interface EngineGroupState {
  chain: Promise<unknown>;
  lastRequestAt: number;
  cooldownUntil: number;
}

const searchCache = new Map<string, SearchCacheEntry>();
const engineGroups = new Map<string, EngineGroupState>();
const inFlightSearches = new Map<
  string,
  Promise<{ provider: string; results: WebSearchResult[] }>
>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getSearchCacheKey(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

function getCachedSearch(key: string): SearchCacheEntry | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    searchCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedSearch(key: string, provider: string, results: WebSearchResult[]): void {
  if (results.length === 0) return;
  if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(key, {
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    provider,
    results,
  });
}

function getEngineGroupState(group: string): EngineGroupState {
  let state = engineGroups.get(group);
  if (!state) {
    state = { chain: Promise.resolve(), lastRequestAt: 0, cooldownUntil: 0 };
    engineGroups.set(group, state);
  }
  return state;
}

function isEngineCoolingDown(engine: SearchEngine): boolean {
  return getEngineGroupState(engine.group).cooldownUntil > Date.now();
}

function markEngineCooldown(engine: SearchEngine, retryAfterMs: number): void {
  const state = getEngineGroupState(engine.group);
  state.cooldownUntil = Math.max(state.cooldownUntil, Date.now() + retryAfterMs);
}

function clearEngineCooldown(engine: SearchEngine): void {
  getEngineGroupState(engine.group).cooldownUntil = 0;
}

function withEngineSlot<T>(engine: SearchEngine, fn: () => Promise<T>): Promise<T> {
  const state = getEngineGroupState(engine.group);
  const run = state.chain.then(async () => {
    const waitUntil = Math.max(state.lastRequestAt + engine.minIntervalMs, state.cooldownUntil);
    const waitMs = waitUntil - Date.now();
    if (waitMs > 0) await sleep(waitMs);
    try {
      return await fn();
    } finally {
      state.lastRequestAt = Date.now();
    }
  });
  state.chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function getSearchHeaders(): Record<string, string> {
  return {
    "User-Agent": LYNX_UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    Referer: "https://lite.duckduckgo.com/lite/",
    DNT: "1",
    Connection: "keep-alive",
  };
}

async function fetchDuckDuckGoLite(query: string): Promise<Response> {
  const url = new URL("https://lite.duckduckgo.com/lite/");
  url.searchParams.set("q", query);
  url.searchParams.set("kl", "wt-wt");
  return fetchWithTimeout(url.toString(), { method: "GET", headers: getSearchHeaders() }, 15000);
}

async function fetchDuckDuckGoHtml(query: string): Promise<Response> {
  const url = new URL("https://html.duckduckgo.com/html/");
  url.searchParams.set("q", query);
  url.searchParams.set("kl", "wt-wt");
  return fetchWithTimeout(url.toString(), { method: "GET", headers: getSearchHeaders() }, 15000);
}

function parseDuckDuckGoLite(html: string): WebSearchResult[] {
  const $ = cheerio.load(html);
  const results: WebSearchResult[] = [];

  $("a.result-link").each((_index, element) => {
    const title = $(element).text().replace(/\s+/g, " ").trim();
    const url = unwrapDuckDuckGoUrl($(element).attr("href"));
    if (!title || !url) return;

    const row = $(element).closest("tr");
    let snippet = row.find(".result-snippet").text().replace(/\s+/g, " ").trim();
    if (!snippet) {
      snippet = row.next().find(".result-snippet").text().replace(/\s+/g, " ").trim();
    }
    if (!snippet) {
      snippet = row.next().text().replace(/\s+/g, " ").trim();
    }

    results.push({ title, url, snippet });
  });

  return results;
}

function parseDuckDuckGoHtml(html: string): WebSearchResult[] {
  const $ = cheerio.load(html);
  const results: WebSearchResult[] = [];

  $("a.result__a").each((_index, element) => {
    const title = $(element).text().replace(/\s+/g, " ").trim();
    const url = unwrapDuckDuckGoUrl($(element).attr("href"));
    if (!title || !url) return;

    const container = $(element).closest(".result");
    let snippet = container.find(".result__snippet").text().replace(/\s+/g, " ").trim();
    if (!snippet) {
      snippet = $(element)
        .closest(".result__body")
        .find(".result__snippet")
        .text()
        .replace(/\s+/g, " ")
        .trim();
    }

    results.push({ title, url, snippet });
  });

  return results;
}

class SearchRateLimitError extends Error {
  retryAfterMs: number;

  constructor(message: string, retryAfterMs = 60000) {
    super(message);
    this.name = "SearchRateLimitError";
    this.retryAfterMs = retryAfterMs;
  }
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "\u2026",
  mdash: "\u2014",
  ndash: "\u2013",
  rsquo: "\u2019",
  lsquo: "\u2018",
  ldquo: "\u201c",
  rdquo: "\u201d",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const isHex = entity[1]?.toLowerCase() === "x";
      const code = Number.parseInt(isHex ? entity.slice(2) : entity.slice(1), isHex ? 16 : 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return match;
    }
    return HTML_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function cleanHtmlText(text: string): string {
  if (!text) return "";
  return decodeHtmlEntities(text.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function getBrowserHeaders(referer: string): Record<string, string> {
  return {
    "User-Agent": BROWSER_UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    Referer: referer,
    DNT: "1",
    Connection: "keep-alive",
  };
}

function looksLikeSearchChallenge(status: number, html: string): boolean {
  if (status === 202 || status === 403 || status === 429) return true;
  return /anubis_challenge|challenge-form|anomaly-modal|unusual traffic|g-recaptcha|h-captcha|id=["']captcha["']/i.test(
    html,
  );
}

function looksLikeDuckDuckGoChallenge(status: number, html: string): boolean {
  if (status === 202 || status === 403 || status === 429) return true;
  return /anomaly-modal|challenge-form|bots use DuckDuckGo|id=["']captcha["']/i.test(html);
}

function unwrapYahooUrl(href?: string): string | null {
  if (!href) return null;
  try {
    const ruMatch = href.match(/\/RU=([^/]+)/i);
    if (ruMatch?.[1]) {
      return decodeURIComponent(ruMatch[1]);
    }

    const parsed = new URL(href, "https://search.yahoo.com");
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch (_e) {
    return null;
  }
  return null;
}

async function searchYahoo(query: string, limit: number): Promise<WebSearchResult[]> {
  const url = new URL("https://search.yahoo.com/search");
  url.searchParams.set("p", query);
  url.searchParams.set("fr2", "p:s,v:w,m:sa:all");

  const response = await fetchWithTimeout(
    url.toString(),
    { headers: getBrowserHeaders("https://search.yahoo.com/") },
    15000,
  );
  const html = await response.text();

  if (looksLikeSearchChallenge(response.status, html)) {
    throw new SearchRateLimitError(`Yahoo HTTP ${response.status}`, 30000);
  }
  if (!response.ok) throw new Error(`Yahoo HTTP ${response.status}`);

  const $ = cheerio.load(html);
  const results: WebSearchResult[] = [];

  $(".algo").each((_index, element) => {
    if (results.length >= limit) return false;

    let anchor = $(element).find("h3 a[href]").first();
    if (anchor.length === 0) anchor = $(element).find("a[href]").first();

    const target = unwrapYahooUrl(anchor.attr("href"));
    const title = $(element).find("h3").first().text().replace(/\s+/g, " ").trim();
    if (!target || !title) return;

    const snippet = $(element).find(".compText").first().text().replace(/\s+/g, " ").trim();

    results.push({ title, url: target, snippet });
  });

  return results;
}

async function searchDuckDuckGoLite(query: string, limit: number): Promise<WebSearchResult[]> {
  const response = await fetchDuckDuckGoLite(query);
  const html = await response.text();

  if (looksLikeDuckDuckGoChallenge(response.status, html)) {
    throw new SearchRateLimitError(`DuckDuckGo Lite HTTP ${response.status}`, 30000);
  }
  if (!response.ok) throw new Error(`DuckDuckGo Lite HTTP ${response.status}`);

  return parseDuckDuckGoLite(html).slice(0, limit);
}

async function searchDuckDuckGoHtml(query: string, limit: number): Promise<WebSearchResult[]> {
  const response = await fetchDuckDuckGoHtml(query);
  const html = await response.text();

  if (looksLikeDuckDuckGoChallenge(response.status, html)) {
    throw new SearchRateLimitError(`DuckDuckGo HTML HTTP ${response.status}`, 30000);
  }
  if (!response.ok) throw new Error(`DuckDuckGo HTML HTTP ${response.status}`);

  return parseDuckDuckGoHtml(html).slice(0, limit);
}

async function searchDuckDuckGoScrape(query: string, limit: number): Promise<WebSearchResult[]> {
  try {
    const data = await duckDuckScrapeSearch(
      query,
      {
        safeSearch: SafeSearchType.MODERATE,
        region: "wt-wt",
      },
      { timeout: 15000 },
    );

    if (data.noResults || !Array.isArray(data.results)) return [];

    return data.results
      .slice(0, limit)
      .map((result) => ({
        title: cleanHtmlText(result.title || ""),
        url: result.url || "",
        snippet: cleanHtmlText(result.description || result.rawDescription || ""),
      }))
      .filter((result) => result.title && result.url);
  } catch (error: any) {
    if (/anomaly|too quickly|rate limit/i.test(error?.message || "")) {
      throw new SearchRateLimitError(`DuckDuckGo Scrape: ${error.message}`, 30000);
    }
    throw error;
  }
}

interface SearchEngine {
  name: string;
  group: string;
  minIntervalMs: number;
  cooldownMs: number;
  search: (query: string, limit: number) => Promise<WebSearchResult[]>;
}

const SEARCH_ENGINES: SearchEngine[] = [
  {
    name: "yahoo",
    group: "yahoo",
    minIntervalMs: 1000,
    cooldownMs: 30000,
    search: searchYahoo,
  },
  {
    name: "duckduckgo-lite",
    group: "duckduckgo",
    minIntervalMs: 1000,
    cooldownMs: 30000,
    search: searchDuckDuckGoLite,
  },
  {
    name: "duckduckgo-html",
    group: "duckduckgo",
    minIntervalMs: 1000,
    cooldownMs: 30000,
    search: searchDuckDuckGoHtml,
  },
  {
    name: "duckduckgo-scrape",
    group: "duckduckgo-scrape",
    minIntervalMs: 1000,
    cooldownMs: 60000,
    search: searchDuckDuckGoScrape,
  },
];

// Launch the next engine group shortly after the previous one if it has not
// answered yet. This keeps the common case (first engine succeeds) at one
// request while avoiding multi-second waits on a slow/blocked engine.
const SEARCH_ENGINE_STAGGER_MS = 600;
const SEARCH_DEADLINE_MS = 15000;

function runEnginePool(
  query: string,
  cacheKey: string,
): Promise<{ provider: string; results: WebSearchResult[] }> {
  const engines = shuffle(SEARCH_ENGINES);

  return new Promise((resolve, reject) => {
    let settled = false;
    let launched = 0;
    let pending = 0;
    let hadValidResponse = false;
    let lastValidProvider = "none";
    const errors: string[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];

    const clearTimers = () => {
      while (timers.length > 0) {
        const timer = timers.pop();
        if (timer) clearTimeout(timer);
      }
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimers();
      fn();
    };

    const maybeFinish = () => {
      if (settled || launched < engines.length || pending > 0) return;
      finish(() => {
        if (hadValidResponse) {
          resolve({ provider: lastValidProvider, results: [] });
          return;
        }
        reject(new Error(`All search engines failed (${errors.join("; ")})`));
      });
    };

    const launch = (engine: SearchEngine) => {
      if (settled) return;
      launched += 1;

      if (isEngineCoolingDown(engine)) {
        errors.push(`${engine.name}: cooling down`);
        maybeFinish();
        return;
      }

      pending += 1;
      withEngineSlot(engine, () => engine.search(query, 20))
        .then((results) => {
          hadValidResponse = true;
          lastValidProvider = engine.name;

          if (results.length > 0) {
            clearEngineCooldown(engine);
            setCachedSearch(cacheKey, engine.name, results);
            finish(() => resolve({ provider: engine.name, results }));
          } else {
            errors.push(`${engine.name}: no results`);
          }
        })
        .catch((error: any) => {
          if (error instanceof SearchRateLimitError) {
            markEngineCooldown(engine, error.retryAfterMs || engine.cooldownMs);
          }
          errors.push(`${engine.name}: ${error?.message || "request failed"}`);
        })
        .finally(() => {
          pending -= 1;
          maybeFinish();
        });
    };

    timers.push(
      setTimeout(() => {
        finish(() => {
          if (hadValidResponse) {
            resolve({ provider: lastValidProvider, results: [] });
            return;
          }
          reject(
            new Error(
              `Search timed out after ${SEARCH_DEADLINE_MS}ms (${errors.join("; ") || "no engine responded"})`,
            ),
          );
        });
      }, SEARCH_DEADLINE_MS),
    );

    engines.forEach((engine, index) => {
      if (index === 0) {
        launch(engine);
        return;
      }
      timers.push(setTimeout(() => launch(engine), index * SEARCH_ENGINE_STAGGER_MS));
    });

    maybeFinish();
  });
}

export async function searchDuckDuckGo(query: string, maxResults = 5): Promise<WebSearchResponse> {
  if (!query || typeof query !== "string") {
    throw new Error("Search query must be a non-empty string");
  }

  const trimmedQuery = query.trim();
  const limit = Math.min(Math.max(Math.floor(Number(maxResults) || 5), 1), 20);
  if (!trimmedQuery) {
    return {
      provider: "none",
      query: trimmedQuery,
      results: [],
      count: 0,
    };
  }

  const cacheKey = getSearchCacheKey(trimmedQuery);
  const cached = getCachedSearch(cacheKey);
  if (cached) {
    const results = cached.results.slice(0, limit);
    return {
      provider: cached.provider,
      query: trimmedQuery,
      results,
      count: results.length,
    };
  }

  const existingSearch = inFlightSearches.get(cacheKey);
  if (existingSearch) {
    const { provider, results } = await existingSearch;
    const limited = results.slice(0, limit);
    return {
      provider,
      query: trimmedQuery,
      results: limited,
      count: limited.length,
    };
  }

  const searchPromise = runEnginePool(trimmedQuery, cacheKey);

  inFlightSearches.set(cacheKey, searchPromise);
  try {
    const { provider, results } = await searchPromise;
    const limited = results.slice(0, limit);
    return {
      provider,
      query: trimmedQuery,
      results: limited,
      count: limited.length,
    };
  } finally {
    inFlightSearches.delete(cacheKey);
  }
}
