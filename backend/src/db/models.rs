//! Row types mirroring `src/db/schema.ts` plus the public DTOs the API returns.

use serde::Serialize;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Setting {
    pub key: String,
    pub value: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct User {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub role: String,
    pub is_active: i64,
    pub token_version: i64,
    pub created_at: i64,
    pub last_login_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicUser {
    pub id: String,
    pub username: String,
    pub role: String,
    pub is_active: bool,
    pub created_at: i64,
    pub last_login_at: Option<i64>,
}

impl From<&User> for PublicUser {
    fn from(user: &User) -> Self {
        Self {
            id: user.id.clone(),
            username: user.username.clone(),
            role: user.role.clone(),
            is_active: user.is_active != 0,
            created_at: user.created_at,
            last_login_at: user.last_login_at,
        }
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Invite {
    pub id: String,
    pub code_hash: String,
    pub role: String,
    pub created_by: String,
    pub expires_at: i64,
    pub used_by: Option<String>,
    pub used_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InviteView {
    pub id: String,
    pub role: String,
    pub created_by: String,
    pub created_by_name: Option<String>,
    pub expires_at: i64,
    pub used_by: Option<String>,
    pub used_by_name: Option<String>,
    pub used_at: Option<i64>,
    pub created_at: i64,
    pub status: &'static str,
}

impl InviteView {
    pub fn status(&self) -> &'static str {
        self.status
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ApiKey {
    pub id: String,
    pub name: String,
    pub key: String,
    pub description: Option<String>,
    pub is_active: i64,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ClientKey {
    pub id: String,
    pub api_key_id: Option<String>,
    pub name: String,
    pub key: String,
    pub is_active: i64,
    pub rate_limit: Option<i64>,
    pub token_limit: Option<i64>,
    pub used_tokens: i64,
    pub allowed_providers: String,
    pub round_robin_providers: i64,
    pub is_follow_upstream: i64,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct UpstreamKey {
    pub id: String,
    pub provider: String,
    pub name: String,
    pub prefix: Option<String>,
    pub api_key: String,
    pub api_keys: Option<String>,
    pub models: Option<String>,
    pub base_url: Option<String>,
    pub is_active: i64,
    pub round_robin: i64,
    pub weight: i64,
    pub follow_upstream: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ModelAlias {
    pub alias: String,
    pub target: String,
    pub description: Option<String>,
    pub enabled: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ModelContextOverride {
    pub pattern: String,
    pub context_window: i64,
    pub max_output_tokens: Option<i64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryLog {
    pub id: String,
    pub client_key_id: Option<String>,
    pub client_key_name: Option<String>,
    pub upstream_key_id: Option<String>,
    pub provider: String,
    pub endpoint: String,
    pub model: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub cached_tokens: i64,
    pub total_tokens: i64,
    pub status_code: i64,
    pub duration_ms: i64,
    pub is_streaming: i64,
    pub error_message: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ToolLog {
    pub id: String,
    pub client_key_id: Option<String>,
    pub client_key_name: Option<String>,
    pub tool_type: String,
    pub provider: Option<String>,
    pub query: Option<String>,
    pub url: Option<String>,
    pub status_code: i64,
    pub duration_ms: i64,
    pub result_count: i64,
    pub content_length: i64,
    pub error_message: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ModelMetricRow {
    pub model: String,
    pub total_requests: i64,
    pub success_requests: Option<i64>,
    pub error_requests: Option<i64>,
    pub avg_duration_ms: Option<f64>,
    pub min_duration_ms: Option<i64>,
    pub max_duration_ms: Option<i64>,
    pub total_prompt_tokens: Option<i64>,
    pub total_completion_tokens: Option<i64>,
    pub total_cached_tokens: Option<i64>,
    pub total_tokens: Option<i64>,
    pub avg_tps: Option<f64>,
    pub max_tps: Option<f64>,
    pub min_tps: Option<f64>,
    pub last_request_at: Option<i64>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct AllTimeModelRow {
    pub model: String,
    pub requests: i64,
    pub success_requests: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub cached_tokens: i64,
    pub total_tokens: i64,
    pub total_duration_ms: i64,
    pub last_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct TelemetryAggregateRow {
    pub model: String,
    pub provider: String,
    pub requests: i64,
    pub success_requests: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub cached_tokens: i64,
    pub tokens: i64,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ClientKeyListRow {
    pub id: String,
    pub api_key_id: Option<String>,
    pub api_key_name: Option<String>,
    pub name: String,
    pub key: String,
    pub is_active: i64,
    pub rate_limit: Option<i64>,
    pub token_limit: Option<i64>,
    pub used_tokens: i64,
    pub allowed_providers: String,
    pub round_robin_providers: i64,
    pub is_follow_upstream: i64,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
    pub total_requests: i64,
    pub total_tokens: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct RouterKeyListRow {
    pub id: String,
    pub name: String,
    pub key: String,
    pub description: Option<String>,
    pub is_active: i64,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
    pub secret_keys_count: i64,
}
