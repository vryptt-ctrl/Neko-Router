use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::Value;

/// JavaScript `String(value)` for the JSON types the API deals with.
pub fn js_string(value: &Value) -> String {
    match value {
        Value::String(value) => value.clone(),
        Value::Number(value) => value.to_string(),
        Value::Bool(value) => value.to_string(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// Milliseconds since the Unix epoch, matching JavaScript's `Date.now()`.
/// All timestamps in the database are stored in this unit.
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// ISO-8601 UTC timestamp with milliseconds, e.g. `2026-12-10T01:00:00.000Z`
/// (equivalent to `new Date(ms).toISOString()`).
pub fn iso8601(ms: i64) -> String {
    let seconds = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000);
    let days = seconds.div_euclid(86_400);
    let time_of_day = seconds.rem_euclid(86_400);
    let hour = time_of_day / 3_600;
    let minute = (time_of_day % 3_600) / 60;
    let second = time_of_day % 60;

    // Civil-from-days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let day_of_era = z - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let mut year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_prime = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_prime + 2) / 5 + 1;
    let month = if month_prime < 10 {
        month_prime + 3
    } else {
        month_prime - 9
    };
    if month <= 2 {
        year += 1;
    }

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

pub fn iso8601_now() -> String {
    iso8601(now_ms())
}

/// `URLSearchParams` component encoding: unreserved characters and `*` are
/// kept, spaces become `+`, everything else is percent-encoded.
pub fn form_encode(value: &str) -> String {
    let mut result = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'*' => {
                result.push(byte as char)
            }
            b' ' => result.push('+'),
            other => result.push_str(&format!("%{other:02X}")),
        }
    }
    result
}

/// Inverse of [`form_encode`] (also decodes `%XX` sequences from URLs).
pub fn form_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                out.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                let high = (bytes[index + 1] as char).to_digit(16);
                let low = (bytes[index + 2] as char).to_digit(16);
                if let (Some(high), Some(low)) = (high, low) {
                    out.push((high * 16 + low) as u8);
                    index += 3;
                } else {
                    out.push(b'%');
                    index += 1;
                }
            }
            other => {
                out.push(other);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Extracts an OAuth `code` from either a raw code or a pasted callback URL.
pub fn extract_oauth_code(input: &str) -> String {
    let trimmed = input.trim();
    let Some(start) = trimmed.find("code=") else {
        return trimmed.to_string();
    };
    let rest = &trimmed[start + "code=".len()..];
    let end = rest.find('&').unwrap_or(rest.len());
    let value = &rest[..end];
    if value.is_empty() {
        trimmed.to_string()
    } else {
        form_decode(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn form_encoding_roundtrips() {
        assert_eq!(form_encode("a b/c"), "a+b%2Fc");
        assert_eq!(form_decode("a+b%2Fc"), "a b/c");
        assert_eq!(
            form_encode("https://x.test/cb?q=1"),
            "https%3A%2F%2Fx.test%2Fcb%3Fq%3D1"
        );
    }

    #[test]
    fn oauth_code_extraction_handles_urls() {
        assert_eq!(extract_oauth_code("abc123"), "abc123");
        assert_eq!(
            extract_oauth_code("http://localhost:1455/auth/callback?code=xyz%2F1&state=s"),
            "xyz/1"
        );
        assert_eq!(extract_oauth_code("code=raw&foo=bar"), "raw");
    }

    #[test]
    fn epoch_formats_like_to_iso_string() {
        assert_eq!(iso8601(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso8601(1_000), "1970-01-01T00:00:01.000Z");
        assert_eq!(iso8601(1_700_000_000_123), "2023-11-14T22:13:20.123Z");
        assert_eq!(iso8601(1_797_000_000_000), "2026-12-11T14:40:00.000Z");
    }
}
