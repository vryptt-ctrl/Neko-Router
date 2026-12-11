//! Web tools: search and readable fetch.

use serde_json::{json, Map, Value};

use super::schema::{as_i64, as_string, object_schema};
use super::{McpToolResult, ToolAuth};
use crate::services::tools::fetch::fetch_web_page;
use crate::services::tools::search::search_duck_duck_go;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WebTool {
    SearchWeb,
    FetchUrl,
}

impl WebTool {
    pub fn all() -> Vec<Self> {
        vec![Self::SearchWeb, Self::FetchUrl]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::SearchWeb => "search_web",
            Self::FetchUrl => "fetch_url",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::SearchWeb => "Search the web and return { title, url, snippet } results.",
            Self::FetchUrl => {
                "Fetch a URL and extract readable text (HTML, JSON, XML or plain text)."
            }
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::SearchWeb => object_schema(
                json!({
                    "query": { "type": "string", "minLength": 1, "description": "Search query" },
                    "maxResults": { "type": "integer", "minimum": 1, "maximum": 20, "description": "Default 5" },
                }),
                &["query"],
            ),
            Self::FetchUrl => object_schema(
                json!({
                    "url": { "type": "string", "minLength": 1, "description": "Absolute http(s) URL" },
                    "maxChars": { "type": "integer", "minimum": 500, "maximum": 100000 },
                }),
                &["url"],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        json!({
            "readOnlyHint": true,
            "destructiveHint": false,
            "idempotentHint": matches!(self, Self::FetchUrl),
            "openWorldHint": true,
        })
    }

    pub async fn call(
        &self,
        state: &AppState,
        _auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        match self {
            Self::SearchWeb => {
                let Some(query) = as_string(args, "query") else {
                    return McpToolResult::error("query is required");
                };
                if query.trim().is_empty() {
                    return McpToolResult::error("query is required");
                }
                let max_results = as_i64(args, "maxResults");
                match search_duck_duck_go(&state.http, query, max_results).await {
                    Ok(result) => {
                        McpToolResult::ok(serde_json::to_string_pretty(&result).unwrap_or_default())
                    }
                    Err(error) => McpToolResult::error(error),
                }
            }
            Self::FetchUrl => {
                let Some(url) = as_string(args, "url") else {
                    return McpToolResult::error("url is required");
                };
                if url.trim().is_empty() {
                    return McpToolResult::error("url is required");
                }
                let max_chars = as_i64(args, "maxChars");
                match fetch_web_page(&state.http, &state.config, url, max_chars).await {
                    Ok(result) => {
                        McpToolResult::ok(serde_json::to_string_pretty(&result).unwrap_or_default())
                    }
                    Err(error) => McpToolResult::error(error),
                }
            }
        }
    }
}
