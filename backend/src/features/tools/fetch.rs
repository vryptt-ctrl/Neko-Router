//! Readable web fetch with SSRF protection, ported from
//! `src/services/tools/fetch.ts`.

use std::collections::{HashMap, VecDeque};
use std::net::IpAddr;
use std::sync::OnceLock;

use futures_util::future::{BoxFuture, Shared};
use futures_util::FutureExt;
use parking_lot::Mutex;
use scraper::{ElementRef, Html, Selector};
use url::Url;

use super::shared::{collapse_ws, fetch_with_timeout, BROWSER_UA, DEFAULT_TIMEOUT};
use super::types::WebFetchResult;
use crate::config::Config;
use crate::platform::util::now_ms;

const DEFAULT_MAX_CONTENT_LENGTH: i64 = 12_000;
const MAX_CONTENT_LENGTH_CAP: i64 = 100_000;
const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
const MIN_RESPONSE_BYTES: usize = 512 * 1024;
const MAX_REDIRECTS: usize = 5;

const FETCH_CACHE_TTL_MS: i64 = 3 * 60 * 1000;
const FETCH_CACHE_MAX_ENTRIES: usize = 100;

fn selector(css: &str) -> Selector {
    Selector::parse(css).expect("static selector is valid")
}

fn normalize_target_url(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("URL must be a non-empty string".to_string());
    }
    let lower = trimmed.to_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("https://{trimmed}"))
    }
}

/// Same ranges as the TypeScript guard, plus IPv4-mapped IPv6 (which the
/// string-prefix version let through).
pub fn is_private_ip(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let octets = v4.octets();
            let (a, b) = (octets[0], octets[1]);
            a == 0
                || a == 10
                || a == 127
                || (a == 169 && b == 254)
                || (a == 172 && (16..=31).contains(&b))
                || (a == 192 && b == 168)
                || (a == 100 && (64..=127).contains(&b))
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_private_ip(&IpAddr::V4(mapped));
            }
            let segments = v6.segments();
            v6.is_unspecified()
                || v6.is_loopback()
                || (segments[0] & 0xfe00) == 0xfc00
                || (segments[0] & 0xffc0) == 0xfe80
        }
    }
}

async fn assert_public_url(config: &Config, url_string: &str) -> Result<(), String> {
    if config.tools_allow_private_hosts {
        return Ok(());
    }

    let url = Url::parse(url_string).map_err(|error| error.to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Only http:// and https:// URLs are supported".to_string());
    }

    let hostname = url
        .host_str()
        .ok_or_else(|| "URL must include a hostname".to_string())?
        .to_lowercase();
    let hostname = hostname.trim_end_matches('.').to_string();
    let unbracketed = hostname
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();

    if hostname == "localhost"
        || hostname.ends_with(".localhost")
        || hostname.ends_with(".local")
        || hostname.ends_with(".internal")
        || hostname.ends_with(".home.arpa")
        || hostname == "metadata.google.internal"
    {
        return Err("Private or internal hostnames are not allowed".to_string());
    }

    if let Ok(ip) = unbracketed.parse::<IpAddr>() {
        if is_private_ip(&ip) {
            return Err("Private or internal IP addresses are not allowed".to_string());
        }
        return Ok(());
    }

    let port = url
        .port_or_known_default()
        .ok_or_else(|| format!("Unable to resolve hostname: {hostname}"))?;
    let addresses = tokio::net::lookup_host((hostname.as_str(), port))
        .await
        .map_err(|_| format!("Unable to resolve hostname: {hostname}"))?;

    let mut any = false;
    for address in addresses {
        any = true;
        if is_private_ip(&address.ip()) {
            return Err("Private or internal IP addresses are not allowed".to_string());
        }
    }
    if !any {
        return Err(format!("Unable to resolve hostname: {hostname}"));
    }

    Ok(())
}

/// Port of the `charset=...` regex used by `getCharset`.
pub fn get_charset(content_type: &str) -> String {
    let lower = content_type.to_lowercase();
    let Some(index) = lower.find("charset") else {
        return "utf-8".to_string();
    };
    let rest = &content_type[index + "charset".len()..];
    let rest = rest.trim_start();
    let Some(rest) = rest.strip_prefix('=') else {
        return "utf-8".to_string();
    };
    let rest = rest.trim_start();
    let rest = rest.strip_prefix('"').unwrap_or(rest);
    let value: String = rest
        .chars()
        .take_while(|ch| *ch != '"' && *ch != ';' && !ch.is_whitespace())
        .collect();
    if value.is_empty() {
        "utf-8".to_string()
    } else {
        value.to_lowercase()
    }
}

fn decode_text(bytes: &[u8], content_type: &str) -> String {
    let charset = get_charset(content_type);
    if let Some(encoding) = encoding_rs::Encoding::for_label(charset.as_bytes()) {
        let (text, _, _) = encoding.decode(bytes);
        return text.into_owned();
    }
    String::from_utf8_lossy(bytes).into_owned()
}

async fn read_bytes_limited(
    response: &mut reqwest::Response,
    max_bytes: usize,
) -> Result<(Vec<u8>, bool), String> {
    let mut collected: Vec<u8> = Vec::new();
    let mut total = 0usize;
    let mut truncated = false;

    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        if total + chunk.len() > max_bytes {
            let remaining = max_bytes.saturating_sub(total);
            collected.extend_from_slice(&chunk[..remaining]);
            truncated = true;
            break;
        }
        collected.extend_from_slice(&chunk);
        total += chunk.len();
    }

    Ok((collected, truncated))
}

pub fn is_textual_content_type(content_type: &str) -> bool {
    let content_type = content_type.to_lowercase();
    content_type.starts_with("text/")
        || content_type.contains("json")
        || content_type.contains("xml")
        || content_type.contains("javascript")
        || content_type.contains("x-www-form-urlencoded")
        || content_type.contains("graphql")
}

pub fn get_response_byte_cap(limit: i64, content_type: &str) -> usize {
    let lower = content_type.to_lowercase();
    if lower.contains("json") || lower.contains("application/xml") || lower.contains("text/xml") {
        return MAX_RESPONSE_BYTES;
    }
    let scaled = (limit * 16 + 64 * 1024).max(MIN_RESPONSE_BYTES as i64);
    MAX_RESPONSE_BYTES.min(scaled as usize)
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

fn within_main<'a>(
    element: ElementRef<'a>,
    main: ElementRef<'a>,
) -> impl Iterator<Item = ElementRef<'a>> {
    std::iter::once(element)
        .chain(element.ancestors().filter_map(ElementRef::wrap))
        .take_while(move |ancestor| ancestor.id() != main.id())
}

fn excluded_ancestor(element: ElementRef<'_>, main: ElementRef<'_>) -> bool {
    const EXCLUDED: [&str; 12] = [
        "script", "style", "noscript", "svg", "iframe", "canvas", "nav", "footer", "header",
        "form", "link", "meta",
    ];
    within_main(element, main).any(|ancestor| EXCLUDED.contains(&ancestor.value().name()))
}

fn hidden_ancestor(element: ElementRef<'_>, main: ElementRef<'_>) -> bool {
    within_main(element, main).any(|ancestor| {
        let style = ancestor
            .value()
            .attr("style")
            .unwrap_or("")
            .replace(' ', "")
            .to_lowercase();
        style.contains("display:none")
            || ancestor
                .value()
                .has_class("hidden", scraper::CaseSensitivity::CaseSensitive)
            || ancestor
                .value()
                .has_class("hide", scraper::CaseSensitivity::CaseSensitive)
    })
}

/// Collapse blank lines and horizontal whitespace like the fallback regex in
/// `extractReadableHtml`.
pub fn normalize_body_text(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut index = 0;

    while index < chars.len() {
        let ch = chars[index];
        if ch == '\n' {
            let mut probe = index + 1;
            while probe < chars.len() && chars[probe].is_whitespace() && chars[probe] != '\n' {
                probe += 1;
            }
            if probe < chars.len() && chars[probe] == '\n' {
                let mut end = probe;
                while end < chars.len() && chars[end] == '\n' {
                    end += 1;
                }
                out.push('\n');
                index = end;
                continue;
            }
        }
        if ch == ' ' || ch == '\t' {
            out.push(' ');
            index += 1;
            while index < chars.len() && (chars[index] == ' ' || chars[index] == '\t') {
                index += 1;
            }
            continue;
        }
        out.push(ch);
        index += 1;
    }

    out.trim().to_string()
}

pub fn extract_readable_html(html: &str, max_chars: usize) -> (String, String, bool) {
    let document = Html::parse_document(html);

    let title = document
        .select(&selector("title"))
        .next()
        .map(|element| collapse_ws(&element.text().collect::<String>()))
        .filter(|title| !title.is_empty())
        .or_else(|| {
            document
                .select(&selector("h1"))
                .next()
                .map(|element| collapse_ws(&element.text().collect::<String>()))
                .filter(|title| !title.is_empty())
        })
        .unwrap_or_else(|| "Untitled Page".to_string());

    let main = document
        .select(&selector("article, main, [role=\"main\"]"))
        .next()
        .or_else(|| document.select(&selector("body")).next());

    let Some(main) = main else {
        return (title, "(Page has no readable text)".to_string(), false);
    };

    let content_selector = selector("h1, h2, h3, h4, h5, p, li, blockquote, pre, code");
    let soft_cap = max_chars + (max_chars / 2).max(2000);

    let mut lines: Vec<String> = Vec::new();
    let mut collected = 0usize;
    let mut limit_reached = false;

    for element in main.select(&content_selector) {
        if collected >= soft_cap {
            limit_reached = true;
            break;
        }
        if excluded_ancestor(element, main) || hidden_ancestor(element, main) {
            continue;
        }

        let tag = element.value().name();
        let text = collapse_ws(&element.text().collect::<String>());
        if text.chars().count() <= 5 {
            continue;
        }

        if tag.starts_with('h') {
            lines.push(format!("\n### {text}\n"));
            collected += text.chars().count() + 6;
        } else if tag == "li" {
            lines.push(format!("- {text}"));
            collected += text.chars().count() + 3;
        } else {
            lines.push(text.clone());
            collected += text.chars().count() + 2;
        }
    }

    let mut clean_text = lines.join("\n\n");
    if clean_text.is_empty() || clean_text.chars().count() < 50 {
        let body_text = document
            .select(&selector("body"))
            .next()
            .map(|body| body.text().collect::<String>())
            .unwrap_or_default();
        let capped: String = body_text.chars().take(max_chars * 4).collect();
        clean_text = normalize_body_text(&capped);
    }

    let mut truncated = limit_reached || clean_text.chars().count() > max_chars;
    if truncated {
        clean_text = format!(
            "{}\n... (content truncated)",
            truncate_chars(&clean_text, max_chars)
        );
    } else {
        // Keep the same shape so callers can rely on the marker only when
        // truncation actually happened.
        truncated = false;
    }

    let content = if clean_text.is_empty() {
        "(Page has no readable text)".to_string()
    } else {
        clean_text
    };

    (title, content, truncated)
}

#[derive(Debug, Clone)]
struct FetchCacheEntry {
    expires_at: i64,
    result: WebFetchResult,
}

#[derive(Debug, Default)]
struct FetchCache {
    entries: HashMap<String, FetchCacheEntry>,
    order: VecDeque<String>,
}

fn fetch_cache() -> &'static Mutex<FetchCache> {
    static CACHE: OnceLock<Mutex<FetchCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(FetchCache::default()))
}

fn get_fetch_cache_key(url: &str, limit: i64) -> String {
    format!("{url}\u{0}{limit}")
}

fn get_cached_fetch(key: &str) -> Option<WebFetchResult> {
    let mut cache = fetch_cache().lock();
    let entry = cache.entries.get(key)?;
    if entry.expires_at <= now_ms() {
        cache.entries.remove(key);
        return None;
    }
    Some(entry.result.clone())
}

fn set_cached_fetch(key: &str, result: &WebFetchResult) {
    let mut cache = fetch_cache().lock();
    while cache.entries.len() >= FETCH_CACHE_MAX_ENTRIES {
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
        FetchCacheEntry {
            expires_at: now_ms() + FETCH_CACHE_TTL_MS,
            result: result.clone(),
        },
    );
}

type FetchOutcome = Result<WebFetchResult, String>;
type SharedFetch = Shared<BoxFuture<'static, FetchOutcome>>;

fn in_flight_fetches() -> &'static Mutex<HashMap<String, SharedFetch>> {
    static IN_FLIGHT: OnceLock<Mutex<HashMap<String, SharedFetch>>> = OnceLock::new();
    IN_FLIGHT.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Port of `fetchWebPage`.
pub async fn fetch_web_page(
    client: &reqwest::Client,
    config: &Config,
    input: &str,
    max_chars: Option<i64>,
) -> Result<WebFetchResult, String> {
    let limit = max_chars
        .unwrap_or(DEFAULT_MAX_CONTENT_LENGTH)
        .clamp(500, MAX_CONTENT_LENGTH_CAP);

    let cache_key = get_fetch_cache_key(&normalize_target_url(input)?, limit);
    if let Some(cached) = get_cached_fetch(&cache_key) {
        return Ok(cached);
    }

    let client = client.clone();
    let config = config.clone();
    let owned_input = input.to_string();
    let shared: SharedFetch =
        async move { fetch_web_page_uncached(&client, &config, &owned_input, limit).await }
            .boxed()
            .shared();

    let existing = {
        let mut in_flight = in_flight_fetches().lock();
        match in_flight.get(&cache_key) {
            Some(existing) => Some(existing.clone()),
            None => {
                in_flight.insert(cache_key.clone(), shared.clone());
                None
            }
        }
    };
    if let Some(existing) = existing {
        return existing.await;
    }

    let outcome = shared.await;
    in_flight_fetches().lock().remove(&cache_key);
    if let Ok(result) = &outcome {
        set_cached_fetch(&cache_key, result);
    }
    outcome
}

async fn fetch_web_page_uncached(
    client: &reqwest::Client,
    config: &Config,
    input: &str,
    limit: i64,
) -> Result<WebFetchResult, String> {
    let mut target_url = normalize_target_url(input)?;
    let mut last_response: Option<reqwest::Response> = None;

    for _redirect_count in 0..=MAX_REDIRECTS {
        assert_public_url(config, &target_url).await?;

        let request = client
            .get(&target_url)
            .header("User-Agent", BROWSER_UA)
            .header(
                "Accept",
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/json,text/plain",
            )
            .header("Accept-Language", "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7")
            .header(
                "Sec-Ch-Ua",
                "\"Chromium\";v=\"128\", \"Not;A=Brand\";v=\"24\", \"Google Chrome\";v=\"128\"",
            )
            .header("Sec-Ch-Ua-Mobile", "?0")
            .header("Sec-Ch-Ua-Platform", "\"Windows\"")
            .header("Sec-Fetch-Dest", "document")
            .header("Sec-Fetch-Mode", "navigate")
            .header("Sec-Fetch-Site", "none")
            .header("Sec-Fetch-User", "?1")
            .header("Upgrade-Insecure-Requests", "1");

        let response = fetch_with_timeout(request, DEFAULT_TIMEOUT).await?;
        let status = response.status().as_u16();

        if !matches!(status, 301 | 302 | 303 | 307 | 308) {
            last_response = Some(response);
            break;
        }

        let Some(location) = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string)
        else {
            last_response = Some(response);
            break;
        };

        drop(response);
        let base = Url::parse(&target_url).map_err(|error| error.to_string())?;
        target_url = base
            .join(&location)
            .map_err(|error| error.to_string())?
            .to_string();
    }

    let response =
        last_response.ok_or_else(|| format!("Too many redirects (max: {MAX_REDIRECTS})"))?;
    if response.status().is_redirection() {
        return Err(format!("Too many redirects (max: {MAX_REDIRECTS})"));
    }
    if !response.status().is_success() {
        let status = response.status();
        let reason = status
            .canonical_reason()
            .map(|reason| format!(" {reason}"))
            .unwrap_or_default();
        return Err(format!(
            "Request failed with HTTP {}{reason}",
            status.as_u16()
        ));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
        .unwrap_or_else(|| "text/plain".to_string());

    let mut response = response;
    let (bytes, byte_truncated) =
        read_bytes_limited(&mut response, get_response_byte_cap(limit, &content_type)).await?;
    let raw_data = decode_text(&bytes, &content_type);

    let trimmed = raw_data.trim_start();
    if content_type.to_lowercase().contains("application/json")
        || trimmed.starts_with('{')
        || trimmed.starts_with('[')
    {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw_data) {
            let formatted =
                serde_json::to_string_pretty(&parsed).unwrap_or_else(|_| raw_data.clone());
            let truncated = byte_truncated || formatted.chars().count() > limit as usize;
            let content = if truncated {
                format!(
                    "{}\n... (content truncated)",
                    truncate_chars(&formatted, limit as usize)
                )
            } else {
                formatted
            };
            return Ok(WebFetchResult {
                url: target_url,
                content_type: "application/json".to_string(),
                title: None,
                content,
                truncated,
            });
        }
    }

    let lower_type = content_type.to_lowercase();
    if lower_type.contains("application/xml") || lower_type.contains("text/xml") {
        let document = Html::parse_document(&raw_data);
        let text_content = collapse_ws(&document.root_element().text().collect::<String>());
        let truncated = byte_truncated || text_content.chars().count() > limit as usize;
        let content = if truncated {
            format!(
                "{}\n... (content truncated)",
                truncate_chars(&text_content, limit as usize)
            )
        } else {
            text_content
        };
        return Ok(WebFetchResult {
            url: target_url,
            content_type: "application/xml".to_string(),
            title: None,
            content,
            truncated,
        });
    }

    if lower_type.contains("text/html") || raw_data.to_lowercase().contains("<html") {
        let (title, content, extracted_truncated) =
            extract_readable_html(&raw_data, limit as usize);
        return Ok(WebFetchResult {
            url: target_url,
            content_type: "text/html".to_string(),
            title: Some(title),
            content,
            truncated: byte_truncated || extracted_truncated,
        });
    }

    if !is_textual_content_type(&content_type) {
        return Ok(WebFetchResult {
            url: target_url,
            content_type,
            title: None,
            content: String::new(),
            truncated: byte_truncated,
        });
    }

    let truncated = byte_truncated || raw_data.chars().count() > limit as usize;
    let content = if truncated {
        format!(
            "{}\n... (content truncated)",
            truncate_chars(&raw_data, limit as usize)
        )
    } else {
        raw_data
    };

    Ok(WebFetchResult {
        url: target_url,
        content_type: if content_type.is_empty() {
            "text/plain".to_string()
        } else {
            content_type
        },
        title: None,
        content,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_ipv4_ranges_are_blocked() {
        for address in [
            "0.0.0.0",
            "10.1.2.3",
            "127.0.0.1",
            "169.254.10.1",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "100.64.0.1",
            "100.127.255.255",
        ] {
            assert!(
                is_private_ip(&address.parse().unwrap()),
                "{address} should be private"
            );
        }
        for address in ["8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1"] {
            assert!(
                !is_private_ip(&address.parse().unwrap()),
                "{address} should be public"
            );
        }
    }

    #[test]
    fn private_ipv6_ranges_are_blocked() {
        for address in [
            "::",
            "::1",
            "fc00::1",
            "fd12::1",
            "fe80::1",
            "::ffff:127.0.0.1",
        ] {
            assert!(
                is_private_ip(&address.parse().unwrap()),
                "{address} should be private"
            );
        }
        assert!(!is_private_ip(&"2001:4860:4860::8888".parse().unwrap()));
    }

    #[test]
    fn target_url_is_normalized() {
        assert_eq!(
            normalize_target_url(" example.com ").unwrap(),
            "https://example.com"
        );
        assert_eq!(
            normalize_target_url("http://example.com").unwrap(),
            "http://example.com"
        );
        assert!(normalize_target_url("   ").is_err());
    }

    #[test]
    fn charset_is_parsed_from_content_type() {
        assert_eq!(get_charset("text/html; charset=UTF-8"), "utf-8");
        assert_eq!(
            get_charset("text/html;charset=\"iso-8859-1\""),
            "iso-8859-1"
        );
        assert_eq!(get_charset("application/json"), "utf-8");
        assert_eq!(get_charset("text/plain; charset="), "utf-8");
    }

    #[test]
    fn textual_content_types_match() {
        assert!(is_textual_content_type("text/html"));
        assert!(is_textual_content_type("application/json"));
        assert!(is_textual_content_type("application/xml"));
        assert!(is_textual_content_type("application/javascript"));
        assert!(!is_textual_content_type("image/png"));
        assert!(!is_textual_content_type("application/pdf"));
    }

    #[test]
    fn response_byte_cap_keeps_json_full_and_scales_text() {
        assert_eq!(
            get_response_byte_cap(12000, "application/json"),
            MAX_RESPONSE_BYTES
        );
        assert_eq!(
            get_response_byte_cap(12000, "text/html"),
            MIN_RESPONSE_BYTES
        );
        assert_eq!(
            get_response_byte_cap(100000, "text/html"),
            100000 * 16 + 64 * 1024
        );
        assert_eq!(get_response_byte_cap(500, "text/plain"), MIN_RESPONSE_BYTES);
    }

    #[test]
    fn readable_html_skips_scripts_nav_and_hidden_nodes() {
        let html = r#"
            <html><head><title>  My   Title </title><style>.x{}</style></head>
            <body>
              <nav><p>Navigation paragraph that is long enough</p></nav>
              <article>
                <h1>Heading One</h1>
                <p>This is the first readable paragraph with enough text.</p>
                <p style="display: none">Hidden paragraph that is long enough.</p>
                <ul><li>Item one</li></ul>
              </article>
            </body></html>
        "#;
        let (title, content, truncated) = extract_readable_html(html, 12000);
        assert_eq!(title, "My Title");
        assert!(content.contains("### Heading One"));
        assert!(content.contains("first readable paragraph"));
        assert!(content.contains("- Item one"));
        assert!(
            !content.contains("Navigation paragraph"),
            "content: {content:?}"
        );
        assert!(
            !content.contains("Hidden paragraph"),
            "content: {content:?}"
        );
        assert!(!truncated);
    }

    #[test]
    fn readable_html_falls_back_to_body_text() {
        let html = "<html><body><div>short</div></body></html>";
        let (_, content, _) = extract_readable_html(html, 12000);
        assert_eq!(content, "short");
    }

    #[test]
    fn readable_html_truncates_with_marker() {
        let paragraph = "word ".repeat(100);
        let html = format!("<html><body><p>{paragraph}</p></body></html>");
        let (_, content, truncated) = extract_readable_html(&html, 100);
        assert!(truncated);
        assert!(content.ends_with("... (content truncated)"));
    }

    #[test]
    fn body_text_normalization_collapses_blank_lines() {
        assert_eq!(normalize_body_text("a\n\n\n b"), "a\n b");
        assert_eq!(normalize_body_text("a  \t b"), "a b");
        assert_eq!(normalize_body_text("  x \n y  "), "x \n y");
    }
}
