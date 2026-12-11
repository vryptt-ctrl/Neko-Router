//! Web search, ported from `src/services/tools/search.ts`.
//!
//! A randomized pool of HTML search engines (Yahoo, DuckDuckGo Lite,
//! DuckDuckGo HTML and a DuckDuckGo scrape fallback) is tried with a short
//! stagger; the first engine that returns results wins. Successful searches
//! are cached for five minutes and identical concurrent searches share one
//! in-flight request.

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use futures_util::future::{BoxFuture, Shared};
use futures_util::FutureExt;
use parking_lot::Mutex;
use rand::seq::SliceRandom;
use scraper::{ElementRef, Html, Selector};
use url::Url;

use super::shared::{collapse_ws, fetch_with_timeout, BROWSER_UA};
use super::types::{WebSearchResponse, WebSearchResult};
use crate::platform::util::now_ms;

const LYNX_UA: &str = "Lynx/2.8.9rel.1 libwww-FM/2.14 SSL-MM/1.4.1 OpenSSL/1.0.2k-fips";

const SEARCH_CACHE_TTL_MS: i64 = 5 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES: usize = 200;

const SEARCH_ENGINE_STAGGER_MS: u64 = 600;
const SEARCH_DEADLINE_MS: u64 = 15_000;
const SEARCH_TIMEOUT_MS: u64 = 15_000;

#[derive(Debug, Clone)]
struct SearchCacheEntry {
    expires_at: i64,
    provider: String,
    results: Vec<WebSearchResult>,
}

#[derive(Debug, Default)]
struct SearchCache {
    entries: HashMap<String, SearchCacheEntry>,
    /// Insertion order, like a JavaScript `Map`.
    order: VecDeque<String>,
}

fn search_cache() -> &'static Mutex<SearchCache> {
    static CACHE: OnceLock<Mutex<SearchCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(SearchCache::default()))
}

fn get_search_cache_key(query: &str) -> String {
    collapse_ws(&query.trim().to_lowercase())
}

fn get_cached_search(key: &str) -> Option<SearchCacheEntry> {
    let mut cache = search_cache().lock();
    let entry = cache.entries.get(key)?;
    if entry.expires_at <= now_ms() {
        cache.entries.remove(key);
        return None;
    }
    Some(entry.clone())
}

fn set_cached_search(key: &str, provider: &str, results: &[WebSearchResult]) {
    if results.is_empty() {
        return;
    }
    let mut cache = search_cache().lock();
    while cache.entries.len() >= SEARCH_CACHE_MAX_ENTRIES {
        let Some(oldest) = cache.order.pop_front() else {
            break;
        };
        cache.entries.remove(&oldest);
    }
    if !cache.entries.contains_key(key) {
        cache.order.push_back(key.to_string());
    }
    cache.entries.insert(
        key.to_string(),
        SearchCacheEntry {
            expires_at: now_ms() + SEARCH_CACHE_TTL_MS,
            provider: provider.to_string(),
            results: results.to_vec(),
        },
    );
}

#[derive(Debug, Default)]
struct EngineGroupState {
    last_request_at: i64,
    cooldown_until: i64,
}

fn engine_groups() -> &'static Mutex<HashMap<String, Arc<tokio::sync::Mutex<EngineGroupState>>>> {
    static GROUPS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<EngineGroupState>>>>> =
        OnceLock::new();
    GROUPS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn engine_group(group: &str) -> Arc<tokio::sync::Mutex<EngineGroupState>> {
    let mut groups = engine_groups().lock();
    groups
        .entry(group.to_string())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(EngineGroupState::default())))
        .clone()
}

async fn is_engine_cooling_down(engine: &SearchEngine) -> bool {
    let state = engine_group(engine.group);
    let guard = state.lock().await;
    guard.cooldown_until > now_ms()
}

async fn mark_engine_cooldown(engine: &SearchEngine, retry_after_ms: i64) {
    let state = engine_group(engine.group);
    let mut guard = state.lock().await;
    guard.cooldown_until = guard.cooldown_until.max(now_ms() + retry_after_ms);
}

async fn clear_engine_cooldown(engine: &SearchEngine) {
    let state = engine_group(engine.group);
    let mut guard = state.lock().await;
    guard.cooldown_until = 0;
}

/// Serializes requests per engine group and enforces the minimum interval,
/// mirroring the promise chain in the TypeScript implementation.
async fn with_engine_slot<F, Fut, T>(engine: &SearchEngine, task: F) -> T
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = T>,
{
    let state = engine_group(engine.group);
    let mut guard = state.lock().await;
    let wait_until = (guard.last_request_at + engine.min_interval_ms).max(guard.cooldown_until);
    let wait_ms = wait_until - now_ms();
    if wait_ms > 0 {
        tokio::time::sleep(Duration::from_millis(wait_ms as u64)).await;
    }
    let result = task().await;
    guard.last_request_at = now_ms();
    result
}

#[derive(Debug, Clone)]
enum EngineError {
    RateLimit {
        message: String,
        retry_after_ms: i64,
    },
    Other(String),
}

impl EngineError {
    fn other(message: impl Into<String>) -> Self {
        Self::Other(message.into())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EngineKind {
    Yahoo,
    DuckDuckGoLite,
    DuckDuckGoHtml,
    DuckDuckGoScrape,
}

#[derive(Debug, Clone, Copy)]
struct SearchEngine {
    name: &'static str,
    group: &'static str,
    min_interval_ms: i64,
    cooldown_ms: i64,
    kind: EngineKind,
}

fn search_engines() -> Vec<SearchEngine> {
    vec![
        SearchEngine {
            name: "yahoo",
            group: "yahoo",
            min_interval_ms: 1000,
            cooldown_ms: 30_000,
            kind: EngineKind::Yahoo,
        },
        SearchEngine {
            name: "duckduckgo-lite",
            group: "duckduckgo",
            min_interval_ms: 1000,
            cooldown_ms: 30_000,
            kind: EngineKind::DuckDuckGoLite,
        },
        SearchEngine {
            name: "duckduckgo-html",
            group: "duckduckgo",
            min_interval_ms: 1000,
            cooldown_ms: 30_000,
            kind: EngineKind::DuckDuckGoHtml,
        },
        SearchEngine {
            name: "duckduckgo-scrape",
            group: "duckduckgo-scrape",
            min_interval_ms: 1000,
            cooldown_ms: 60_000,
            kind: EngineKind::DuckDuckGoScrape,
        },
    ]
}

struct EngineOutcome {
    engine: SearchEngine,
    result: Result<Vec<WebSearchResult>, EngineError>,
}

fn selector(css: &str) -> Selector {
    Selector::parse(css).expect("static selector is valid")
}

fn element_text(element: ElementRef<'_>) -> String {
    collapse_ws(&element.text().collect::<String>())
}

fn closest_matching<'a>(element: ElementRef<'a>, selector: &Selector) -> Option<ElementRef<'a>> {
    element
        .ancestors()
        .filter_map(ElementRef::wrap)
        .find(|ancestor| selector.matches(ancestor))
}

fn next_element_sibling(element: ElementRef<'_>) -> Option<ElementRef<'_>> {
    element.next_siblings().filter_map(ElementRef::wrap).next()
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok()?;
            let value = u8::from_str_radix(hex, 16).ok()?;
            out.push(value);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn unwrap_duck_duckgo_url(href: Option<&str>) -> Option<String> {
    let href = href?;
    let base = Url::parse("https://duckduckgo.com").ok()?;
    let parsed = base.join(href).ok()?;
    if let Some((_, real)) = parsed.query_pairs().find(|(key, _)| key == "uddg") {
        return Some(real.into_owned());
    }
    if parsed.scheme() == "http" || parsed.scheme() == "https" {
        return Some(parsed.to_string());
    }
    None
}

fn unwrap_yahoo_url(href: Option<&str>) -> Option<String> {
    let href = href?;
    let lower = href.to_ascii_lowercase();
    if let Some(index) = lower.find("/ru=") {
        let rest = &href[index + 4..];
        let end = rest.find('/').unwrap_or(rest.len());
        return percent_decode(&rest[..end]);
    }

    let base = Url::parse("https://search.yahoo.com").ok()?;
    let parsed = base.join(href).ok()?;
    if parsed.scheme() == "http" || parsed.scheme() == "https" {
        Some(parsed.to_string())
    } else {
        None
    }
}

fn looks_like_search_challenge(status: u16, html: &str) -> bool {
    if matches!(status, 202 | 403 | 429) {
        return true;
    }
    let lower = html.to_lowercase();
    [
        "anubis_challenge",
        "challenge-form",
        "anomaly-modal",
        "unusual traffic",
        "g-recaptcha",
        "h-captcha",
        "id=\"captcha\"",
        "id='captcha'",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn looks_like_duck_duck_go_challenge(status: u16, html: &str) -> bool {
    if matches!(status, 202 | 403 | 429) {
        return true;
    }
    let lower = html.to_lowercase();
    [
        "anomaly-modal",
        "challenge-form",
        "bots use duckduckgo",
        "id=\"captcha\"",
        "id='captcha'",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn parse_duck_duck_go_lite(html: &str) -> Vec<WebSearchResult> {
    let document = Html::parse_document(html);
    let link_selector = selector("a.result-link");
    let snippet_selector = selector(".result-snippet");
    let row_selector = selector("tr");
    let mut results = Vec::new();

    for element in document.select(&link_selector) {
        let title = element_text(element);
        let Some(url) = unwrap_duck_duckgo_url(element.value().attr("href")) else {
            continue;
        };
        if title.is_empty() {
            continue;
        }

        let row = closest_matching(element, &row_selector);
        let mut snippet = row
            .and_then(|row| row.select(&snippet_selector).next())
            .map(element_text)
            .unwrap_or_default();
        if snippet.is_empty() {
            if let Some(next_row) = row.and_then(next_element_sibling) {
                snippet = next_row
                    .select(&snippet_selector)
                    .next()
                    .map(element_text)
                    .unwrap_or_default();
                if snippet.is_empty() {
                    snippet = element_text(next_row);
                }
            }
        }

        results.push(WebSearchResult {
            title,
            url,
            snippet,
        });
    }

    results
}

fn parse_duck_duck_go_html(html: &str) -> Vec<WebSearchResult> {
    let document = Html::parse_document(html);
    let link_selector = selector("a.result__a");
    let snippet_selector = selector(".result__snippet");
    let result_selector = selector(".result");
    let body_selector = selector(".result__body");
    let mut results = Vec::new();

    for element in document.select(&link_selector) {
        let title = element_text(element);
        let Some(url) = unwrap_duck_duckgo_url(element.value().attr("href")) else {
            continue;
        };
        if title.is_empty() {
            continue;
        }

        let mut snippet = closest_matching(element, &result_selector)
            .and_then(|container| container.select(&snippet_selector).next())
            .map(element_text)
            .unwrap_or_default();
        if snippet.is_empty() {
            snippet = closest_matching(element, &body_selector)
                .and_then(|container| container.select(&snippet_selector).next())
                .map(element_text)
                .unwrap_or_default();
        }

        results.push(WebSearchResult {
            title,
            url,
            snippet,
        });
    }

    results
}

fn parse_yahoo(html: &str, limit: usize) -> Vec<WebSearchResult> {
    let document = Html::parse_document(html);
    let algo_selector = selector(".algo");
    let anchor_selector = selector("h3 a[href]");
    let fallback_anchor_selector = selector("a[href]");
    let heading_selector = selector("h3");
    let snippet_selector = selector(".compText");
    let mut results = Vec::new();

    for element in document.select(&algo_selector) {
        if results.len() >= limit {
            break;
        }

        let anchor = element
            .select(&anchor_selector)
            .next()
            .or_else(|| element.select(&fallback_anchor_selector).next());
        let Some(anchor) = anchor else {
            continue;
        };
        let Some(url) = unwrap_yahoo_url(anchor.value().attr("href")) else {
            continue;
        };
        let title = element
            .select(&heading_selector)
            .next()
            .map(element_text)
            .unwrap_or_default();
        if title.is_empty() {
            continue;
        }
        let snippet = element
            .select(&snippet_selector)
            .next()
            .map(element_text)
            .unwrap_or_default();

        results.push(WebSearchResult {
            title,
            url,
            snippet,
        });
    }

    results
}

fn lynx_headers(builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    builder
        .header("User-Agent", LYNX_UA)
        .header(
            "Accept",
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )
        .header("Accept-Language", "en-US,en;q=0.9,id;q=0.8")
        .header("Cache-Control", "no-cache")
        .header("Pragma", "no-cache")
        .header("Referer", "https://lite.duckduckgo.com/lite/")
        .header("DNT", "1")
        .header("Connection", "keep-alive")
}

fn browser_headers(builder: reqwest::RequestBuilder, referer: &str) -> reqwest::RequestBuilder {
    builder
        .header("User-Agent", BROWSER_UA)
        .header(
            "Accept",
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        )
        .header("Accept-Language", "en-US,en;q=0.9,id;q=0.8")
        .header("Cache-Control", "no-cache")
        .header("Pragma", "no-cache")
        .header("Referer", referer)
        .header("DNT", "1")
        .header("Connection", "keep-alive")
}

async fn fetch_html(request: reqwest::RequestBuilder) -> Result<(u16, String), EngineError> {
    let response = fetch_with_timeout(request, Duration::from_millis(SEARCH_TIMEOUT_MS))
        .await
        .map_err(EngineError::other)?;
    let status = response.status().as_u16();
    let html = response
        .text()
        .await
        .map_err(|error| EngineError::other(error.to_string()))?;
    Ok((status, html))
}

async fn search_yahoo(
    client: &reqwest::Client,
    query: &str,
    limit: usize,
) -> Result<Vec<WebSearchResult>, EngineError> {
    let url = Url::parse_with_params(
        "https://search.yahoo.com/search",
        &[("p", query), ("fr2", "p:s,v:w,m:sa:all")],
    )
    .map_err(|error| EngineError::other(error.to_string()))?;

    let (status, html) = fetch_html(browser_headers(
        client.get(url),
        "https://search.yahoo.com/",
    ))
    .await?;

    if looks_like_search_challenge(status, &html) {
        return Err(EngineError::RateLimit {
            message: format!("Yahoo HTTP {status}"),
            retry_after_ms: 30_000,
        });
    }
    if !(200..300).contains(&status) {
        return Err(EngineError::other(format!("Yahoo HTTP {status}")));
    }

    Ok(parse_yahoo(&html, limit))
}

async fn search_duck_duck_go_lite(
    client: &reqwest::Client,
    query: &str,
    limit: usize,
) -> Result<Vec<WebSearchResult>, EngineError> {
    let url = Url::parse_with_params(
        "https://lite.duckduckgo.com/lite/",
        &[("q", query), ("kl", "wt-wt")],
    )
    .map_err(|error| EngineError::other(error.to_string()))?;

    let (status, html) = fetch_html(lynx_headers(client.get(url))).await?;

    if looks_like_duck_duck_go_challenge(status, &html) {
        return Err(EngineError::RateLimit {
            message: format!("DuckDuckGo Lite HTTP {status}"),
            retry_after_ms: 30_000,
        });
    }
    if !(200..300).contains(&status) {
        return Err(EngineError::other(format!("DuckDuckGo Lite HTTP {status}")));
    }

    Ok(parse_duck_duck_go_lite(&html)
        .into_iter()
        .take(limit)
        .collect())
}

async fn search_duck_duck_go_html(
    client: &reqwest::Client,
    query: &str,
    limit: usize,
) -> Result<Vec<WebSearchResult>, EngineError> {
    let url = Url::parse_with_params(
        "https://html.duckduckgo.com/html/",
        &[("q", query), ("kl", "wt-wt")],
    )
    .map_err(|error| EngineError::other(error.to_string()))?;

    let (status, html) = fetch_html(lynx_headers(client.get(url))).await?;

    if looks_like_duck_duck_go_challenge(status, &html) {
        return Err(EngineError::RateLimit {
            message: format!("DuckDuckGo HTML HTTP {status}"),
            retry_after_ms: 30_000,
        });
    }
    if !(200..300).contains(&status) {
        return Err(EngineError::other(format!("DuckDuckGo HTML HTTP {status}")));
    }

    Ok(parse_duck_duck_go_html(&html)
        .into_iter()
        .take(limit)
        .collect())
}

/// The Bun version delegates to `duck-duck-scrape`; here the HTML endpoint is
/// queried with a form POST and parsed with the same extractor.
async fn search_duck_duck_go_scrape(
    client: &reqwest::Client,
    query: &str,
    limit: usize,
) -> Result<Vec<WebSearchResult>, EngineError> {
    let request = lynx_headers(client.post("https://html.duckduckgo.com/html/"))
        .form(&[("q", query), ("kl", "wt-wt")]);
    let (status, html) = fetch_html(request).await?;

    if looks_like_duck_duck_go_challenge(status, &html) {
        return Err(EngineError::RateLimit {
            message: format!("DuckDuckGo Scrape: HTTP {status}"),
            retry_after_ms: 30_000,
        });
    }
    if !(200..300).contains(&status) {
        return Err(EngineError::other(format!(
            "DuckDuckGo Scrape: HTTP {status}"
        )));
    }

    Ok(parse_duck_duck_go_html(&html)
        .into_iter()
        .take(limit)
        .collect())
}

async fn run_engine(
    client: &reqwest::Client,
    engine: SearchEngine,
    query: &str,
) -> Result<Vec<WebSearchResult>, EngineError> {
    match engine.kind {
        EngineKind::Yahoo => search_yahoo(client, query, 20).await,
        EngineKind::DuckDuckGoLite => search_duck_duck_go_lite(client, query, 20).await,
        EngineKind::DuckDuckGoHtml => search_duck_duck_go_html(client, query, 20).await,
        EngineKind::DuckDuckGoScrape => search_duck_duck_go_scrape(client, query, 20).await,
    }
}

async fn run_engine_pool(
    client: &reqwest::Client,
    query: &str,
    cache_key: &str,
) -> Result<(String, Vec<WebSearchResult>), String> {
    let mut engines = search_engines();
    engines.shuffle(&mut rand::rng());

    let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel::<EngineOutcome>();
    for (index, engine) in engines.iter().copied().enumerate() {
        let sender = sender.clone();
        let client = client.clone();
        let query = query.to_string();
        tokio::spawn(async move {
            if index > 0 {
                tokio::time::sleep(Duration::from_millis(
                    index as u64 * SEARCH_ENGINE_STAGGER_MS,
                ))
                .await;
            }

            let result = if is_engine_cooling_down(&engine).await {
                Err(EngineError::other("cooling down"))
            } else {
                with_engine_slot(&engine, || run_engine(&client, engine, &query)).await
            };

            let _ = sender.send(EngineOutcome { engine, result });
        });
    }
    drop(sender);

    let deadline = tokio::time::sleep(Duration::from_millis(SEARCH_DEADLINE_MS));
    tokio::pin!(deadline);

    let mut pending = engines.len();
    let mut had_valid_response = false;
    let mut last_valid_provider = "none".to_string();
    let mut errors: Vec<String> = Vec::new();
    let mut timed_out = false;

    while pending > 0 {
        tokio::select! {
            _ = &mut deadline => {
                timed_out = true;
                break;
            }
            outcome = receiver.recv() => {
                let Some(outcome) = outcome else { break };
                pending -= 1;
                match outcome.result {
                    Ok(results) => {
                        had_valid_response = true;
                        last_valid_provider = outcome.engine.name.to_string();
                        if !results.is_empty() {
                            clear_engine_cooldown(&outcome.engine).await;
                            set_cached_search(cache_key, outcome.engine.name, &results);
                            return Ok((outcome.engine.name.to_string(), results));
                        }
                        errors.push(format!("{}: no results", outcome.engine.name));
                    }
                    Err(EngineError::RateLimit { message, retry_after_ms }) => {
                        let retry_after_ms = if retry_after_ms > 0 {
                            retry_after_ms
                        } else {
                            outcome.engine.cooldown_ms
                        };
                        mark_engine_cooldown(&outcome.engine, retry_after_ms).await;
                        errors.push(format!("{}: {message}", outcome.engine.name));
                    }
                    Err(EngineError::Other(message)) => {
                        errors.push(format!("{}: {message}", outcome.engine.name));
                    }
                }
            }
        }
    }

    if had_valid_response {
        return Ok((last_valid_provider, Vec::new()));
    }
    if timed_out {
        Err(format!(
            "Search timed out after {SEARCH_DEADLINE_MS}ms ({})",
            if errors.is_empty() {
                "no engine responded".to_string()
            } else {
                errors.join("; ")
            }
        ))
    } else {
        Err(format!("All search engines failed ({})", errors.join("; ")))
    }
}

type SearchOutcome = Result<(String, Vec<WebSearchResult>), String>;
type SharedSearch = Shared<BoxFuture<'static, SearchOutcome>>;

fn in_flight_searches() -> &'static Mutex<HashMap<String, SharedSearch>> {
    static IN_FLIGHT: OnceLock<Mutex<HashMap<String, SharedSearch>>> = OnceLock::new();
    IN_FLIGHT.get_or_init(|| Mutex::new(HashMap::new()))
}

fn to_search_response(
    outcome: SearchOutcome,
    query: &str,
    limit: usize,
) -> Result<WebSearchResponse, String> {
    let (provider, results) = outcome?;
    let results: Vec<WebSearchResult> = results.into_iter().take(limit).collect();
    Ok(WebSearchResponse {
        provider,
        query: query.to_string(),
        count: results.len(),
        results,
    })
}

/// Port of `searchDuckDuckGo`.
pub async fn search_duck_duck_go(
    client: &reqwest::Client,
    query: &str,
    max_results: Option<i64>,
) -> Result<WebSearchResponse, String> {
    if query.is_empty() {
        return Err("Search query must be a non-empty string".to_string());
    }

    let trimmed = query.trim();
    let limit = max_results.unwrap_or(5).clamp(1, 20) as usize;
    if trimmed.is_empty() {
        return Ok(WebSearchResponse {
            provider: "none".to_string(),
            query: trimmed.to_string(),
            results: Vec::new(),
            count: 0,
        });
    }

    let cache_key = get_search_cache_key(trimmed);
    if let Some(cached) = get_cached_search(&cache_key) {
        let results: Vec<WebSearchResult> = cached.results.into_iter().take(limit).collect();
        return Ok(WebSearchResponse {
            provider: cached.provider,
            query: trimmed.to_string(),
            count: results.len(),
            results,
        });
    }

    let client = client.clone();
    let owned_query = trimmed.to_string();
    let owned_key = cache_key.clone();
    let shared: SharedSearch =
        async move { run_engine_pool(&client, &owned_query, &owned_key).await }
            .boxed()
            .shared();

    let existing = {
        let mut in_flight = in_flight_searches().lock();
        match in_flight.get(&cache_key) {
            Some(existing) => Some(existing.clone()),
            None => {
                in_flight.insert(cache_key.clone(), shared.clone());
                None
            }
        }
    };
    if let Some(existing) = existing {
        return to_search_response(existing.await, trimmed, limit);
    }

    let outcome = shared.await;
    in_flight_searches().lock().remove(&cache_key);
    to_search_response(outcome, trimmed, limit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_key_is_normalized() {
        assert_eq!(get_search_cache_key("  Bun   Elysia "), "bun elysia");
        assert_eq!(get_search_cache_key("A\nB\tC"), "a b c");
    }

    #[test]
    fn percent_decoding_handles_utf8_and_rejects_garbage() {
        assert_eq!(
            percent_decode("hello%20world"),
            Some("hello world".to_string())
        );
        assert_eq!(percent_decode("%E2%9C%93"), Some("✓".to_string()));
        assert_eq!(percent_decode("100%"), Some("100%".to_string()));
        assert_eq!(percent_decode("%zz"), None);
    }

    #[test]
    fn duckduckgo_redirect_is_unwrapped() {
        assert_eq!(
            unwrap_duck_duckgo_url(Some(
                "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&rut=x"
            )),
            Some("https://example.com/a?b=1".to_string())
        );
        assert_eq!(
            unwrap_duck_duckgo_url(Some("https://example.com/direct")),
            Some("https://example.com/direct".to_string())
        );
        assert_eq!(unwrap_duck_duckgo_url(None), None);
    }

    #[test]
    fn yahoo_redirect_is_unwrapped() {
        assert_eq!(
            unwrap_yahoo_url(Some(
                "https://r.search.yahoo.com/_ylt=x/RV=2/RE=1/RO=10/RU=https%3A%2F%2Fexample.com%2Fpage/RK=2"
            )),
            Some("https://example.com/page".to_string())
        );
        assert_eq!(
            unwrap_yahoo_url(Some("https://example.com/direct")),
            Some("https://example.com/direct".to_string())
        );
    }

    #[test]
    fn challenge_detection_matches_markers() {
        assert!(looks_like_duck_duck_go_challenge(200, "anomaly-modal"));
        assert!(looks_like_duck_duck_go_challenge(429, ""));
        assert!(!looks_like_duck_duck_go_challenge(
            200,
            "<html>results</html>"
        ));
        assert!(looks_like_search_challenge(200, "unusual traffic"));
        assert!(!looks_like_search_challenge(200, "normal"));
    }

    #[test]
    fn parses_duckduckgo_lite_rows() {
        let html = r#"
            <html><body><table>
              <tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com">Example</a></td></tr>
              <tr><td class="result-snippet"> A   snippet </td></tr>
              <tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fother.test">Other</a></td></tr>
              <tr><td class="result-snippet">Other snippet</td></tr>
            </table></body></html>
        "#;
        let results = parse_duck_duck_go_lite(html);
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].title, "Example");
        assert_eq!(results[0].url, "https://example.com");
        assert_eq!(results[0].snippet, "A snippet");
        assert_eq!(results[1].snippet, "Other snippet");
    }

    #[test]
    fn parses_duckduckgo_html_results() {
        let html = r#"
            <html><body>
              <div class="result results_links">
                <div class="result__body">
                  <h2><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fx">Title Here</a></h2>
                  <a class="result__snippet">Snippet text</a>
                </div>
              </div>
            </body></html>
        "#;
        let results = parse_duck_duck_go_html(html);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].title, "Title Here");
        assert_eq!(results[0].url, "https://example.com/x");
        assert_eq!(results[0].snippet, "Snippet text");
    }

    #[test]
    fn parses_yahoo_results_and_respects_limit() {
        let html = r#"
            <html><body>
              <div class="algo">
                <h3><a href="https://r.search.yahoo.com/_ylt=x/RU=https%3A%2F%2Fexample.com%2Fone/RK=2">One</a></h3>
                <p class="compText">First snippet</p>
              </div>
              <div class="algo">
                <h3><a href="https://r.search.yahoo.com/_ylt=x/RU=https%3A%2F%2Fexample.com%2Ftwo/RK=2">Two</a></h3>
                <p class="compText">Second snippet</p>
              </div>
            </body></html>
        "#;
        let results = parse_yahoo(html, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].title, "One");
        assert_eq!(results[0].url, "https://example.com/one");
        assert_eq!(results[0].snippet, "First snippet");
    }
}
