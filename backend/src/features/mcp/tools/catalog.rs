//! Model catalog tools.

use serde_json::{json, Map, Value};

use super::schema::{as_string, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::features::models::catalog as model_catalog;
use crate::features::telemetry::service::{self as telemetry, ModelStatusStats};
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CatalogTool {
    ListModels,
    ModelStatus,
    GetModel,
}

impl CatalogTool {
    pub fn all() -> Vec<Self> {
        vec![Self::ListModels, Self::ModelStatus, Self::GetModel]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::ListModels => "list_models",
            Self::ModelStatus => "model_status",
            Self::GetModel => "get_model",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::ListModels => "List the models exposed by the router with provider and status.",
            Self::ModelStatus => "24-hour health, latency and TPS metrics per model.",
            Self::GetModel => {
                "Look up one model in the catalog with its capabilities and 24-hour metrics."
            }
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::ListModels => object_schema(json!({}), &[]),
            Self::ModelStatus => object_schema(
                json!({ "model": { "type": "string", "description": "Optional model id filter" } }),
                &[],
            ),
            Self::GetModel => object_schema(
                json!({ "model": { "type": "string", "minLength": 1, "description": "Model id" } }),
                &["model"],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        json!({
            "readOnlyHint": true,
            "destructiveHint": false,
            "idempotentHint": true,
            "openWorldHint": false,
        })
    }

    pub async fn call(
        &self,
        state: &AppState,
        auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        match self {
            Self::ListModels => {
                match model_catalog::available_models(
                    &state.db,
                    &state.http,
                    auth.client_key.as_ref(),
                    None,
                )
                .await
                {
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
            Self::GetModel => {
                let Some(model_id) = as_string(args, "model") else {
                    return McpToolResult::error("model is required");
                };
                let models = match model_catalog::available_models(
                    &state.db,
                    &state.http,
                    auth.client_key.as_ref(),
                    None,
                )
                .await
                {
                    Ok(models) => models,
                    Err(error) => return McpToolResult::error(error.message),
                };
                let needle = model_id.trim().to_lowercase();
                let Some(model) = models.into_iter().find(|model| {
                    model
                        .get("id")
                        .and_then(Value::as_str)
                        .map(|id| id.to_lowercase() == needle)
                        .unwrap_or(false)
                }) else {
                    return McpToolResult::error(format!("Model \"{model_id}\" not found"));
                };
                let metrics =
                    match telemetry::model_metrics_24h(&state.db.read, 24 * 60 * 60 * 1000, None)
                        .await
                    {
                        Ok(metrics) => metrics,
                        Err(error) => return McpToolResult::error(error.to_string()),
                    };
                let status = model
                    .get("id")
                    .and_then(Value::as_str)
                    .and_then(|id| metrics.get(id))
                    .map(model_stat_json);
                McpToolResult::ok(pretty(&json!({ "model": model, "status24h": status })))
            }
        }
    }
}

fn model_stat_json(stat: &ModelStatusStats) -> Value {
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
