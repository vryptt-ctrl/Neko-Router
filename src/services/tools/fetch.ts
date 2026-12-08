import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import * as cheerio from "cheerio";
import { env } from "../../config/env";
import { BROWSER_UA, fetchWithTimeout } from "./shared";
import type { WebFetchResult } from "./types";

const DEFAULT_MAX_CONTENT_LENGTH = 12000;
const MAX_CONTENT_LENGTH_CAP = 100000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MIN_RESPONSE_BYTES = 512 * 1024;
const MAX_REDIRECTS = 5;

const FETCH_CACHE_TTL_MS = 3 * 60 * 1000;
const FETCH_CACHE_MAX_ENTRIES = 100;

function normalizeTargetUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("URL must be a non-empty string");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isPrivateIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const parts = address.split(".").map((part) => Number(part));
    const [a, b] = parts;
    if (a === undefined || b === undefined) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    return (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80")
    );
  }
  return false;
}

async function assertPublicUrl(urlString: string): Promise<void> {
  if (env.toolsAllowPrivateHosts) return;

  const url = new URL(urlString);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported");
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const unbracketed = hostname.replace(/^\[/, "").replace(/\]$/, "");

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa") ||
    hostname === "metadata.google.internal"
  ) {
    throw new Error("Private or internal hostnames are not allowed");
  }

  if (isIP(unbracketed)) {
    if (isPrivateIp(unbracketed)) {
      throw new Error("Private or internal IP addresses are not allowed");
    }
    return;
  }

  let addresses: { address: string }[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch (_e) {
    throw new Error(`Unable to resolve hostname: ${hostname}`);
  }

  if (addresses.length === 0) {
    throw new Error(`Unable to resolve hostname: ${hostname}`);
  }

  if (addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new Error("Private or internal IP addresses are not allowed");
  }
}

function getCharset(contentType: string): string {
  const match = /charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  return match?.[1]?.toLowerCase() || "utf-8";
}

async function readTextLimited(
  response: Response,
  maxBytes: number,
  contentType: string,
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) {
    return { text: await response.text(), truncated: false };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (total + value.byteLength > maxBytes) {
        chunks.push(value.slice(0, maxBytes - total));
        total = maxBytes;
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }

      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder(getCharset(contentType)).decode(merged);
  } catch (_e) {
    text = new TextDecoder("utf-8").decode(merged);
  }

  return { text, truncated };
}

function isTextualContentType(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return (
    type.startsWith("text/") ||
    type.includes("json") ||
    type.includes("xml") ||
    type.includes("javascript") ||
    type.includes("x-www-form-urlencoded") ||
    type.includes("graphql")
  );
}

function extractReadableHtml(
  html: string,
  maxChars: number,
): { title: string; content: string; truncated: boolean } {
  const $ = cheerio.load(html);

  $("script, style, noscript, svg, iframe, canvas, nav, footer, header, form, link, meta").remove();

  const title =
    $("title").text().replace(/\s+/g, " ").trim() ||
    $("h1").first().text().replace(/\s+/g, " ").trim() ||
    "Untitled Page";

  let main = $('article, main, [role="main"]');
  if (main.length === 0) main = $("body");

  main.find('[style*="display:none"], [style*="display: none"], .hidden, .hide').remove();

  const lines: string[] = [];
  const softCap = maxChars + Math.max(2000, Math.floor(maxChars * 0.5));
  let collected = 0;
  let limitReached = false;

  main.find("h1, h2, h3, h4, h5, p, li, blockquote, pre, code").each((_i, element) => {
    if (collected >= softCap) {
      limitReached = true;
      return false;
    }

    const tag = element.tagName.toLowerCase();
    const text = $(element).text().replace(/\s+/g, " ").trim();
    if (text.length <= 5) return;

    if (tag.startsWith("h")) {
      lines.push(`\n### ${text}\n`);
      collected += text.length + 6;
    } else if (tag === "li") {
      lines.push(`- ${text}`);
      collected += text.length + 3;
    } else {
      lines.push(text);
      collected += text.length + 2;
    }
  });

  let cleanText = lines.join("\n\n");
  if (!cleanText || cleanText.length < 50) {
    const bodyText = $("body").text();
    const cappedBody = bodyText.length > maxChars * 4 ? bodyText.slice(0, maxChars * 4) : bodyText;
    cleanText = cappedBody
      .replace(/\n\s*\n+/g, "\n")
      .replace(/[ \t]+/g, " ")
      .trim();
  }

  const truncated = limitReached || cleanText.length > maxChars;
  if (truncated) {
    cleanText = `${cleanText.slice(0, maxChars)}\n... (content truncated)`;
  }

  return {
    title,
    content: cleanText || "(Page has no readable text)",
    truncated,
  };
}

interface FetchCacheEntry {
  expiresAt: number;
  result: WebFetchResult;
}

const fetchCache = new Map<string, FetchCacheEntry>();
const inFlightFetches = new Map<string, Promise<WebFetchResult>>();

function getFetchCacheKey(url: string, limit: number): string {
  return `${url}\u0000${limit}`;
}

function getCachedFetch(key: string): WebFetchResult | null {
  const entry = fetchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    fetchCache.delete(key);
    return null;
  }
  return entry.result;
}

function setCachedFetch(key: string, result: WebFetchResult): void {
  if (fetchCache.size >= FETCH_CACHE_MAX_ENTRIES) {
    const oldestKey = fetchCache.keys().next().value;
    if (oldestKey) fetchCache.delete(oldestKey);
  }
  fetchCache.set(key, {
    expiresAt: Date.now() + FETCH_CACHE_TTL_MS,
    result,
  });
}

function getResponseByteCap(limit: number, contentType: string): number {
  // JSON/XML are parsed as a whole, so keep the full cap. HTML/plain text only
  // need enough bytes to produce `limit` characters; downloading the entire
  // multi-megabyte body just to slice it is what made large pages feel slow.
  if (/json/i.test(contentType) || /(?:application|text)\/xml/i.test(contentType)) {
    return MAX_RESPONSE_BYTES;
  }
  return Math.min(MAX_RESPONSE_BYTES, Math.max(MIN_RESPONSE_BYTES, limit * 16 + 64 * 1024));
}

export async function fetchWebPage(
  input: string,
  maxChars = DEFAULT_MAX_CONTENT_LENGTH,
): Promise<WebFetchResult> {
  const limit = Math.min(
    Math.max(Math.floor(Number(maxChars) || DEFAULT_MAX_CONTENT_LENGTH), 500),
    MAX_CONTENT_LENGTH_CAP,
  );

  const cacheKey = getFetchCacheKey(normalizeTargetUrl(input), limit);
  const cached = getCachedFetch(cacheKey);
  if (cached) return { ...cached };

  const existingFetch = inFlightFetches.get(cacheKey);
  if (existingFetch) return { ...(await existingFetch) };

  const fetchPromise = fetchWebPageUncached(input, limit);
  inFlightFetches.set(cacheKey, fetchPromise);
  try {
    const result = await fetchPromise;
    setCachedFetch(cacheKey, result);
    return { ...result };
  } finally {
    inFlightFetches.delete(cacheKey);
  }
}

async function fetchWebPageUncached(input: string, limit: number): Promise<WebFetchResult> {
  let targetUrl = normalizeTargetUrl(input);
  let response: Response | null = null;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    await assertPublicUrl(targetUrl);

    response = await fetchWithTimeout(targetUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/json,text/plain",
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "Sec-Ch-Ua": '"Chromium";v="128", "Not;A=Brand";v="24", "Google Chrome";v="128"',
        "Sec-Ch-Ua-Mobile": "?0",
        "Sec-Ch-Ua-Platform": '"Windows"',
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        "Sec-Fetch-User": "?1",
        "Upgrade-Insecure-Requests": "1",
      },
      redirect: "manual",
    });

    if (![301, 302, 303, 307, 308].includes(response.status)) break;

    const location = response.headers.get("location");
    if (!location) break;

    await response.body?.cancel().catch(() => {});
    targetUrl = new URL(location, targetUrl).toString();
  }

  if (!response) {
    throw new Error("Failed to fetch the requested URL");
  }

  if (response.status >= 300 && response.status < 400) {
    throw new Error(`Too many redirects (max: ${MAX_REDIRECTS})`);
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(
      `Request failed with HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`,
    );
  }

  const contentType = response.headers.get("content-type") || "text/plain";
  const textResult = await readTextLimited(
    response,
    getResponseByteCap(limit, contentType),
    contentType,
  );
  const rawData = textResult.text;
  const byteTruncated = textResult.truncated;

  if (
    /application\/json/i.test(contentType) ||
    (typeof rawData === "string" &&
      (rawData.trim().startsWith("{") || rawData.trim().startsWith("[")))
  ) {
    try {
      const parsed = JSON.parse(rawData);
      const formatted = JSON.stringify(parsed, null, 2);
      const truncated = byteTruncated || formatted.length > limit;
      return {
        url: targetUrl,
        contentType: "application/json",
        content: truncated ? `${formatted.slice(0, limit)}\n... (content truncated)` : formatted,
        truncated,
      };
    } catch (_e) {
      // Not valid JSON, continue as another format.
    }
  }

  if (/application\/xml|text\/xml/i.test(contentType)) {
    const $ = cheerio.load(rawData, { xmlMode: true });
    const textContent = $.text().replace(/\s+/g, " ").trim();
    const truncated = byteTruncated || textContent.length > limit;
    return {
      url: targetUrl,
      contentType: "application/xml",
      content: truncated ? `${textContent.slice(0, limit)}\n... (content truncated)` : textContent,
      truncated,
    };
  }

  if (/text\/html/i.test(contentType) || /<html/i.test(rawData)) {
    const extracted = extractReadableHtml(rawData, limit);
    return {
      url: targetUrl,
      contentType: "text/html",
      title: extracted.title,
      content: extracted.content,
      truncated: byteTruncated || extracted.truncated,
    };
  }

  if (!isTextualContentType(contentType)) {
    return {
      url: targetUrl,
      contentType,
      content: "",
      truncated: byteTruncated,
    };
  }

  const truncated = byteTruncated || rawData.length > limit;
  return {
    url: targetUrl,
    contentType: contentType || "text/plain",
    content: truncated ? `${rawData.slice(0, limit)}\n... (content truncated)` : rawData,
    truncated,
  };
}
