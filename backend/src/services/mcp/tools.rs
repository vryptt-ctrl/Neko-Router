//! MCP tool registry, ported from `src/services/mcp/tools.ts`.
//!
//! Every tool wraps an existing service so the MCP surface stays thin and
//! consistent with the HTTP routes.

use serde_json::{json, Map, Value};

use crate::db::repo::{keys, model_aliases as alias_repo, upstreams as upstream_repo};
use crate::services::model_aliases::{self as alias_service, AliasView, UpsertInput};
use crate::services::model_catalog;
use crate::services::telemetry::{self, TelemetryStatsOptions};
use crate::services::tools::fetch::fetch_web_page;
use crate::services::tools::search::search_duck_duck_go;
use crate::services::upstreams::mask_key;
use crate::state::AppState;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpToolResult {
    pub text: String,
    pub is_error: bool,
}

impl McpToolResult {
    fn ok(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            is_error: false,
        }
    }

    fn error(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            is_error: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum McpTool {
    SearchWeb,
    FetchUrl,
    ListModels,
    ModelStatus,
    TelemetryStats,
    ListClientKeys,
    ListUpstreams,
    ListRouterKeys,
    ListModelAliases,
    CreateModelAlias,
    DeleteModelAlias,
}

fn object_schema(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": false,
    })
}

fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_default()
}

fn as_string<'a>(args: &'a Map<String, Value>, name: &str) -> Option<&'a str> {
    args.get(name).and_then(Value::as_str)
}

fn as_number(args: &Map<String, Value>, name: &str) -> Option<f64> {
    args.get(name)
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
}

impl McpTool {
    pub fn name(&self) -> &'static str {
        match self {
            Self::SearchWeb => "search_web",
            Self::FetchUrl => "fetch_url",
            Self::ListModels => "list_models",
            Self::ModelStatus => "model_status",
            Self::TelemetryStats => "telemetry_stats",
            Self::ListClientKeys => "list_client_keys",
            Self::ListUpstreams => "list_upstreams",
            Self::ListRouterKeys => "list_router_keys",
            Self::ListModelAliases => "list_model_aliases",
            Self::CreateModelAlias => "create_model_alias",
            Self::DeleteModelAlias => "delete_model_alias",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::SearchWeb => "Search the web and return { title, url, snippet } results.",
            Self::FetchUrl => {
                "Fetch a URL and extract readable text (HTML, JSON, XML or plain text)."
            }
            Self::ListModels => "List the models exposed by the router with provider and status.",
            Self::ModelStatus => "24-hour health, latency and TPS metrics per model.",
            Self::TelemetryStats => {
                "Aggregated request, token and cost statistics for a time window."
            }
            Self::ListClientKeys => {
                "List AI proxy secret keys with masked values, quotas and status."
            }
            Self::ListUpstreams => "List upstream providers with masked credentials.",
            Self::ListRouterKeys => "List router integration API keys (masked).",
            Self::ListModelAliases => "List public model aliases and their targets.",
            Self::CreateModelAlias => {
                "Create or update a public model alias pointing at a real model id."
            }
            Self::DeleteModelAlias => "Delete a public model alias.",
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::SearchWeb => object_schema(
                json!({
                    "query": { "type": "string", "description": "Search query" },
                    "maxResults": { "type": "number", "minimum": 1, "maximum": 20, "description": "Default 5" },
                }),
                &["query"],
            ),
            Self::FetchUrl => object_schema(
                json!({
                    "url": { "type": "string", "description": "Absolute http(s) URL" },
                    "maxChars": { "type": "number", "minimum": 500, "maximum": 100000 },
                }),
                &["url"],
            ),
            Self::ListModels
            | Self::ListClientKeys
            | Self::ListUpstreams
            | Self::ListRouterKeys
            | Self::ListModelAliases => object_schema(json!({}), &[]),
            Self::ModelStatus => object_schema(
                json!({ "model": { "type": "string", "description": "Optional model id filter" } }),
                &[],
            ),
            Self::TelemetryStats => object_schema(
                json!({ "hours": { "type": "number", "minimum": 0, "description": "0 or omitted = all time" } }),
                &[],
            ),
            Self::CreateModelAlias => object_schema(
                json!({
                    "alias": { "type": "string", "description": "Public name, e.g. fast-chat" },
                    "target": { "type": "string", "description": "Real model id" },
                    "description": { "type": "string" },
                }),
                &["alias", "target"],
            ),
            Self::DeleteModelAlias => {
                object_schema(json!({ "alias": { "type": "string" } }), &["alias"])
            }
        }
    }

    pub fn descriptor(&self) -> Value {
        json!({
            "name": self.name(),
            "description": self.description(),
            "inputSchema": self.input_schema(),
        })
    }

    pub async fn call(&self, state: &AppState, args: &Map<String, Value>) -> McpToolResult {
        match self {
            Self::SearchWeb => {
                let Some(query) = as_string(args, "query") else {
                    return McpToolResult::error("query is required");
                };
                if query.trim().is_empty() {
                    return McpToolResult::error("query is required");
                }
                let max_results = as_number(args, "maxResults").map(|value| value as i64);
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
                let max_chars = as_number(args, "maxChars").map(|value| value as i64);
                match fetch_web_page(&state.http, &state.config, url, max_chars).await {
                    Ok(result) => {
                        McpToolResult::ok(serde_json::to_string_pretty(&result).unwrap_or_default())
                    }
                    Err(error) => McpToolResult::error(error),
                }
            }
            Self::ListModels => {
                match model_catalog::available_models(&state.db, &state.http, None, None).await {
                    Ok(models) => {
                        let entries: Vec<Value> = models
                            .iter()
                            .map(|model| {
                                let mut object = Map::new();
                                for field in ["id", "name", "provider", "status", "context_window"]
                                {
                                    if let Some(value) = model.get(field) {
                                        if !value.is_null() {
                                            object.insert(field.to_string(), value.clone());
                                        }
                                    }
                                }
                                Value::Object(object)
                            })
                            .collect();
                        McpToolResult::ok(pretty(&Value::Array(entries)))
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::ModelStatus => {
                let filter = as_string(args, "model").map(str::to_lowercase);
                match telemetry::model_metrics_24h(&state.db.read, 24 * 60 * 60 * 1000, None).await
                {
                    Ok(metrics) => {
                        let mut rows: Vec<(String, Value)> = metrics
                            .into_iter()
                            .filter(|(model, _)| {
                                filter
                                    .as_ref()
                                    .map(|filter| model.to_lowercase().contains(filter))
                                    .unwrap_or(true)
                            })
                            .map(|(model, stat)| (model, model_stat_json(&stat)))
                            .collect();
                        rows.sort_by(|a, b| a.0.cmp(&b.0));
                        let entries: Vec<Value> =
                            rows.into_iter().map(|(_, value)| value).collect();
                        McpToolResult::ok(pretty(&Value::Array(entries)))
                    }
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::TelemetryStats => {
                let hours = as_number(args, "hours");
                let options = match hours {
                    None => TelemetryStatsOptions {
                        time_range_ms: None,
                        since: None,
                        all: false,
                    },
                    Some(hours) if hours <= 0.0 => TelemetryStatsOptions {
                        time_range_ms: None,
                        since: None,
                        all: true,
                    },
                    Some(hours) => TelemetryStatsOptions {
                        time_range_ms: Some((hours * 3_600_000.0) as i64),
                        since: None,
                        all: false,
                    },
                };
                match telemetry::stats(&state.db.read, &state.active_requests, options).await {
                    Ok(stats) => McpToolResult::ok(pretty(&stats)),
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::ListClientKeys => match keys::list_client_keys(&state.db.read).await {
                Ok(rows) => {
                    let entries: Vec<Value> = rows
                        .into_iter()
                        .map(|row| {
                            json!({
                                "id": row.id,
                                "name": row.name,
                                "key": mask_key(&row.key),
                                "isActive": row.is_active != 0,
                                "tokenLimit": row.token_limit,
                                "usedTokens": row.used_tokens,
                                "rateLimit": row.rate_limit,
                                "allowedProviders": row.allowed_providers,
                            })
                        })
                        .collect();
                    McpToolResult::ok(pretty(&Value::Array(entries)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::ListUpstreams => match upstream_repo::list_upstreams(&state.db.read).await {
                Ok(rows) => {
                    let entries: Vec<Value> = rows
                        .into_iter()
                        .map(|row| {
                            json!({
                                "id": row.id,
                                "provider": row.provider,
                                "name": row.name,
                                "prefix": row.prefix,
                                "baseUrl": row.base_url,
                                "isActive": row.is_active != 0,
                                "followUpstream": row.follow_upstream != 0,
                                "roundRobin": row.round_robin != 0,
                                "weight": row.weight,
                                "apiKey": mask_key(&row.api_key),
                            })
                        })
                        .collect();
                    McpToolResult::ok(pretty(&Value::Array(entries)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::ListRouterKeys => match keys::list_router_keys(&state.db.read).await {
                Ok(rows) => {
                    let entries: Vec<Value> = rows
                        .into_iter()
                        .map(|row| {
                            json!({
                                "id": row.id,
                                "name": row.name,
                                "key": mask_key(&row.key),
                                "isActive": row.is_active != 0,
                                "lastUsedAt": row.last_used_at,
                            })
                        })
                        .collect();
                    McpToolResult::ok(pretty(&Value::Array(entries)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::ListModelAliases => match alias_repo::list_aliases(&state.db.read).await {
                Ok(rows) => {
                    let aliases: Vec<AliasView> = rows.iter().map(AliasView::from).collect();
                    McpToolResult::ok(serde_json::to_string_pretty(&aliases).unwrap_or_default())
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::CreateModelAlias => {
                let (Some(alias), Some(target)) =
                    (as_string(args, "alias"), as_string(args, "target"))
                else {
                    return McpToolResult::error("alias and target are required");
                };
                let description =
                    as_string(args, "description").map(|value| Some(value.to_string()));
                match alias_service::upsert(
                    &state.db,
                    UpsertInput {
                        alias: alias.to_string(),
                        target: target.to_string(),
                        description,
                        enabled: None,
                    },
                )
                .await
                {
                    Ok(alias_service::AliasWrite::Success(alias)) => McpToolResult::ok(pretty(
                        &serde_json::to_value(alias).unwrap_or(Value::Null),
                    )),
                    Ok(alias_service::AliasWrite::Invalid(error)) => McpToolResult::error(error),
                    Ok(alias_service::AliasWrite::NotFound) => {
                        McpToolResult::error("Alias not found")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::DeleteModelAlias => {
                let Some(alias) = as_string(args, "alias") else {
                    return McpToolResult::error("alias is required");
                };
                match alias_service::delete(&state.db, alias).await {
                    Ok(true) => McpToolResult::ok(format!("Alias \"{alias}\" deleted")),
                    Ok(false) => McpToolResult::error(format!("Alias \"{alias}\" not found")),
                    Err(error) => McpToolResult::error(error.message),
                }
            }
        }
    }
}

fn model_stat_json(stat: &telemetry::ModelStatusStats) -> Value {
    json!({
        "model": stat.model,
        "totalRequests": stat.total_requests,
        "successRequests": stat.success_requests,
        "errorRequests": stat.error_requests,
        "successRate": stat.success_rate,
        "avgLatencyMs": stat.avg_latency_ms,
        "minLatencyMs": stat.min_latency_ms,
        "maxLatencyMs": stat.max_latency_ms,
        "avgTps": stat.avg_tps,
        "maxTps": stat.max_tps,
        "minTps": stat.min_tps,
        "promptTokens": stat.prompt_tokens,
        "completionTokens": stat.completion_tokens,
        "cachedTokens": stat.cached_tokens,
        "totalTokens": stat.total_tokens,
        "lastRequestAt": stat.last_request_at,
        "status": stat.status,
    })
}

pub fn mcp_tools() -> Vec<McpTool> {
    vec![
        McpTool::SearchWeb,
        McpTool::FetchUrl,
        McpTool::ListModels,
        McpTool::ModelStatus,
        McpTool::TelemetryStats,
        McpTool::ListClientKeys,
        McpTool::ListUpstreams,
        McpTool::ListRouterKeys,
        McpTool::ListModelAliases,
        McpTool::CreateModelAlias,
        McpTool::DeleteModelAlias,
    ]
}

pub fn find_mcp_tool(name: &str) -> Option<McpTool> {
    mcp_tools().into_iter().find(|tool| tool.name() == name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_contains_every_ported_tool() {
        let names: Vec<&str> = mcp_tools().iter().map(McpTool::name).collect();
        assert_eq!(names.len(), 11);
        for expected in [
            "search_web",
            "fetch_url",
            "list_models",
            "model_status",
            "telemetry_stats",
            "list_client_keys",
            "list_upstreams",
            "list_router_keys",
            "list_model_aliases",
            "create_model_alias",
            "delete_model_alias",
        ] {
            assert!(names.contains(&expected), "missing {expected}");
            assert!(find_mcp_tool(expected).is_some());
        }
        assert!(find_mcp_tool("nope").is_none());
    }

    #[test]
    fn schemas_are_objects_with_declared_required_fields() {
        let schema = McpTool::SearchWeb.input_schema();
        assert_eq!(schema["type"], "object");
        assert_eq!(schema["additionalProperties"], false);
        assert_eq!(schema["required"], json!(["query"]));
        assert_eq!(schema["properties"]["maxResults"]["maximum"], 20);

        let descriptor = McpTool::DeleteModelAlias.descriptor();
        assert_eq!(descriptor["name"], "delete_model_alias");
        assert_eq!(descriptor["inputSchema"]["required"], json!(["alias"]));
    }
}
