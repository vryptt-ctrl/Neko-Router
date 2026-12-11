//! Incremental SSE line reader, ported from `src/lib/sse.ts`.
//!
//! Splitting on `\n` over raw bytes is UTF-8 safe: multi-byte sequences never
//! contain `0x0A`, so a complete line is always valid UTF-8. An incomplete tail
//! stays buffered until the next chunk (or `flush`).

#[derive(Default)]
pub struct SseLineReader {
    buffer: Vec<u8>,
}

impl SseLineReader {
    pub fn new() -> Self {
        Self::default()
    }

    /// Appends a chunk and returns every complete line it produced.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.buffer.extend_from_slice(chunk);

        let mut lines = Vec::new();
        while let Some(position) = self.buffer.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = self.buffer.drain(..=position).collect();
            lines.push(String::from_utf8_lossy(&line[..line.len() - 1]).to_string());
        }
        lines
    }

    /// Returns the remaining buffered text, if any.
    pub fn flush(&mut self) -> Vec<String> {
        if self.buffer.is_empty() {
            return Vec::new();
        }
        let line = String::from_utf8_lossy(&self.buffer).to_string();
        self.buffer.clear();
        vec![line]
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseField {
    pub field: String,
    pub value: String,
}

/// Parses one SSE line into its field/value pair. Blank lines and comments
/// return `None`.
pub fn parse_sse_line(line: &str) -> Option<SseField> {
    if line.is_empty() || line.starts_with(':') {
        return None;
    }

    match line.find(':') {
        Some(index) => {
            let field = line[..index].to_string();
            let mut value = line[index + 1..].to_string();
            if value.starts_with(' ') {
                value.remove(0);
            }
            Some(SseField { field, value })
        }
        None => Some(SseField {
            field: line.to_string(),
            value: String::new(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_across_chunk_boundaries() {
        let mut reader = SseLineReader::new();
        assert!(reader.push(b"data: hel").is_empty());
        let lines = reader.push(b"lo\n\ndata: world\n");
        assert_eq!(lines, vec!["data: hello", "", "data: world"]);
        assert!(reader.flush().is_empty());
    }

    #[test]
    fn handles_multibyte_split_between_chunks() {
        let text = "data: héllo\n".as_bytes();
        let mut reader = SseLineReader::new();
        // Split in the middle of the two-byte `é`.
        let first = reader.push(&text[..8]);
        assert!(first.is_empty());
        let rest = reader.push(&text[8..]);
        assert_eq!(rest, vec!["data: héllo"]);
    }

    #[test]
    fn flush_returns_partial_line() {
        let mut reader = SseLineReader::new();
        reader.push(b"data: partial");
        assert_eq!(reader.flush(), vec!["data: partial"]);
        assert!(reader.flush().is_empty());
    }

    #[test]
    fn parses_fields_like_the_typescript_helper() {
        assert_eq!(
            parse_sse_line("data: hello"),
            Some(SseField {
                field: "data".into(),
                value: "hello".into()
            })
        );
        assert_eq!(
            parse_sse_line("event: message_start"),
            Some(SseField {
                field: "event".into(),
                value: "message_start".into()
            })
        );
        assert_eq!(parse_sse_line(": comment"), None);
        assert_eq!(parse_sse_line(""), None);
        assert_eq!(
            parse_sse_line("data"),
            Some(SseField {
                field: "data".into(),
                value: String::new()
            })
        );
    }
}
