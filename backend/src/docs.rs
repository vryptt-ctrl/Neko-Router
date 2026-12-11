//! Swagger UI at `/swagger`.
//!
//! The OpenAPI document is generated from the route table below instead of
//! annotating every handler with `#[utoipa::path]`. The table mirrors what is
//! registered in `app.rs`; keep it in sync when adding routes. Schemas are
//! intentionally shallow (generic JSON bodies), matching the fact that most
//! handlers proxy `serde_json::Value` payloads.

use actix_web::web;
use serde_json::{json, Map, Value};
use utoipa::openapi::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

/// (path, method, tag, summary)
const ROUTES: &[(&str, &str, &str, &str)] = &[
    // Health
    ("/health", "get", "System", "Healthcheck probe"),
    // Auth
    (
        "/api/auth/status",
        "get",
        "Auth",
        "Setup requirement and session status",
    ),
    (
        "/api/auth/setup",
        "post",
        "Auth",
        "Create the first owner account",
    ),
    (
        "/api/auth/register",
        "post",
        "Auth",
        "Register with an invite code",
    ),
    (
        "/api/auth/login",
        "post",
        "Auth",
        "Log in and set the session cookie",
    ),
    ("/api/auth/me", "get", "Auth", "Current session user"),
    (
        "/api/auth/change-password",
        "post",
        "Auth",
        "Change your own password",
    ),
    (
        "/api/auth/logout-all",
        "post",
        "Auth",
        "Invalidate every session",
    ),
    (
        "/api/auth/logout",
        "post",
        "Auth",
        "Clear the session cookie",
    ),
    // Users
    ("/api/users", "get", "Users", "List dashboard users (owner)"),
    (
        "/api/users/{id}",
        "patch",
        "Users",
        "Update role or active state (owner)",
    ),
    (
        "/api/users/{id}/reset-password",
        "post",
        "Users",
        "Reset a user's password (owner)",
    ),
    (
        "/api/users/{id}",
        "delete",
        "Users",
        "Delete a user (owner)",
    ),
    // Invites
    (
        "/api/invites",
        "get",
        "Invites",
        "List invite codes (owner)",
    ),
    (
        "/api/invites",
        "post",
        "Invites",
        "Create an invite code (owner)",
    ),
    (
        "/api/invites/{id}",
        "delete",
        "Invites",
        "Revoke an invite code (owner)",
    ),
    // Client keys
    ("/api/keys", "get", "Keys", "List client access keys"),
    ("/api/keys", "post", "Keys", "Create a client access key"),
    (
        "/api/keys/batch-delete",
        "post",
        "Keys",
        "Delete several client keys",
    ),
    ("/api/keys/{id}", "patch", "Keys", "Update a client key"),
    ("/api/keys/{id}", "delete", "Keys", "Delete a client key"),
    (
        "/api/keys/{id}/rotate",
        "post",
        "Keys",
        "Rotate a client key",
    ),
    (
        "/api/keys/{id}/regenerate",
        "post",
        "Keys",
        "Regenerate a client key",
    ),
    (
        "/api/keys/{id}/adjust-quota",
        "post",
        "Keys",
        "Adjust quota and limits",
    ),
    (
        "/api/keys/{id}/reset-quota",
        "post",
        "Keys",
        "Reset used tokens to zero",
    ),
    (
        "/api/keys/{id}/toggle-provider",
        "post",
        "Keys",
        "Enable or disable a provider",
    ),
    // Router keys
    (
        "/api/router-keys",
        "get",
        "Router Keys",
        "List router integration keys",
    ),
    (
        "/api/router-keys",
        "post",
        "Router Keys",
        "Create a router integration key",
    ),
    (
        "/api/router-keys/batch-delete",
        "post",
        "Router Keys",
        "Delete several router keys",
    ),
    (
        "/api/router-keys/{id}",
        "patch",
        "Router Keys",
        "Update a router key",
    ),
    (
        "/api/router-keys/{id}",
        "delete",
        "Router Keys",
        "Delete a router key",
    ),
    (
        "/api/router-keys/{id}/toggle",
        "patch",
        "Router Keys",
        "Toggle a router key",
    ),
    (
        "/api/router-keys/{id}/rotate",
        "post",
        "Router Keys",
        "Rotate a router key",
    ),
    (
        "/api/router-keys/{id}/regenerate",
        "post",
        "Router Keys",
        "Regenerate a router key",
    ),
    // Upstreams
    (
        "/api/upstreams",
        "get",
        "Upstreams",
        "List upstream providers",
    ),
    (
        "/api/upstreams",
        "post",
        "Upstreams",
        "Create an upstream provider",
    ),
    ("/api/upstreams/{id}", "get", "Upstreams", "Upstream detail"),
    (
        "/api/upstreams/{id}",
        "patch",
        "Upstreams",
        "Update an upstream provider",
    ),
    (
        "/api/upstreams/{id}",
        "delete",
        "Upstreams",
        "Delete an upstream provider",
    ),
    (
        "/api/upstreams/{id}/fetch-models",
        "post",
        "Upstreams",
        "Discover upstream models",
    ),
    (
        "/api/upstreams/{id}/models/toggle",
        "post",
        "Upstreams",
        "Enable or disable models",
    ),
    (
        "/api/upstreams/{id}/keys",
        "post",
        "Upstreams",
        "Add keys to the pool",
    ),
    (
        "/api/upstreams/{id}/keys/import",
        "post",
        "Upstreams",
        "Mass import keys",
    ),
    (
        "/api/upstreams/{id}/keys/delete-batch",
        "post",
        "Upstreams",
        "Delete several pool keys",
    ),
    (
        "/api/upstreams/{id}/keys/toggle-all",
        "post",
        "Upstreams",
        "Toggle every pool key",
    ),
    (
        "/api/upstreams/{id}/keys/toggle",
        "post",
        "Upstreams",
        "Toggle one pool key",
    ),
    (
        "/api/upstreams/{id}/keys/{keyId}",
        "delete",
        "Upstreams",
        "Delete one pool key",
    ),
    (
        "/api/upstreams/test-key",
        "post",
        "Upstreams",
        "Test an ad-hoc provider key",
    ),
    (
        "/api/upstreams/{id}/test",
        "post",
        "Upstreams",
        "Test an upstream provider",
    ),
    (
        "/api/upstreams/{id}/test-all",
        "post",
        "Upstreams",
        "Test every pool key",
    ),
    (
        "/api/upstreams/{id}/keys/{keyId}/test",
        "post",
        "Upstreams",
        "Test one pool key",
    ),
    // Upstream OAuth
    (
        "/api/upstreams/generate-alias",
        "get",
        "Upstream OAuth",
        "Generate a random alias",
    ),
    (
        "/api/upstreams/copilot/device-code",
        "post",
        "Upstream OAuth",
        "Start GitHub device flow",
    ),
    (
        "/api/upstreams/copilot/poll-token",
        "post",
        "Upstream OAuth",
        "Poll GitHub device token",
    ),
    (
        "/api/upstreams/antigravity/auth-url",
        "post",
        "Upstream OAuth",
        "Build Antigravity auth URL",
    ),
    (
        "/api/upstreams/antigravity/exchange",
        "post",
        "Upstream OAuth",
        "Exchange Antigravity code",
    ),
    (
        "/api/upstreams/codex/auth-url",
        "post",
        "Upstream OAuth",
        "Build Codex auth URL",
    ),
    (
        "/api/upstreams/codex/status",
        "get",
        "Upstream OAuth",
        "Codex callback session status",
    ),
    (
        "/api/upstreams/codex/exchange",
        "post",
        "Upstream OAuth",
        "Exchange Codex code",
    ),
    (
        "/api/upstreams/codex/import-token",
        "post",
        "Upstream OAuth",
        "Import a ChatGPT token",
    ),
    // API providers
    (
        "/api/api-providers/bandelbanget/status",
        "get",
        "API Providers",
        "BandelBanget cards status",
    ),
    (
        "/api/api-providers/bandelbanget/models",
        "get",
        "API Providers",
        "Live BandelBanget models",
    ),
    (
        "/api/api-providers/bandelbanget/sync",
        "post",
        "API Providers",
        "Sync follow-upstream models",
    ),
    (
        "/api/api-providers/bandelbanget/test",
        "post",
        "API Providers",
        "Test BandelBanget connectivity",
    ),
    (
        "/api/api-providers/bandelbanget/toggle",
        "post",
        "API Providers",
        "Toggle a provider",
    ),
    (
        "/api/api-providers/bandelbanget/quick-key",
        "post",
        "API Providers",
        "Create a follow-upstream key",
    ),
    // Playground
    (
        "/api/playground/bootstrap",
        "get",
        "Playground",
        "Sanitized client keys for the playground",
    ),
    (
        "/api/playground/chat",
        "post",
        "Playground",
        "Playground chat (OpenAI format)",
    ),
    (
        "/api/playground/messages",
        "post",
        "Playground",
        "Playground chat (Anthropic format)",
    ),
    // Models & aliases
    (
        "/api/models",
        "get",
        "Models",
        "Model catalog with usage statistics",
    ),
    ("/api/model-aliases", "get", "Models", "List model aliases"),
    (
        "/api/model-aliases",
        "post",
        "Models",
        "Create or update a model alias",
    ),
    (
        "/api/model-aliases/{alias}",
        "patch",
        "Models",
        "Update a model alias",
    ),
    (
        "/api/model-aliases/{alias}",
        "delete",
        "Models",
        "Delete a model alias",
    ),
    (
        "/api/model-context-overrides",
        "get",
        "Models",
        "List model context overrides",
    ),
    (
        "/api/model-context-overrides",
        "put",
        "Models",
        "Create or update a model context override",
    ),
    (
        "/api/model-context-overrides",
        "delete",
        "Models",
        "Delete a model context override",
    ),
    // Telemetry
    (
        "/api/telemetry/active",
        "get",
        "Telemetry",
        "Active upstream ids",
    ),
    (
        "/api/telemetry/stats",
        "get",
        "Telemetry",
        "Token and latency aggregates",
    ),
    (
        "/api/telemetry/logs",
        "get",
        "Telemetry",
        "Recent request logs",
    ),
    (
        "/api/telemetry/tool-logs",
        "get",
        "Telemetry",
        "Recent tool logs",
    ),
    // Admin
    (
        "/api/admin/settings/optimizations",
        "get",
        "Admin",
        "Read optimizer settings",
    ),
    (
        "/api/admin/settings/optimizations",
        "post",
        "Admin",
        "Update optimizer settings",
    ),
    (
        "/api/admin/cache/clear",
        "post",
        "Admin",
        "Purge the exact response cache",
    ),
    (
        "/api/admin/telemetry/clear-errors",
        "post",
        "Admin",
        "Delete failed telemetry rows",
    ),
    (
        "/api/admin/db/export",
        "get",
        "Admin",
        "Download a SQLite backup",
    ),
    (
        "/api/admin/db/import",
        "post",
        "Admin",
        "Upload and validate a SQLite backup",
    ),
    ("/api/admin/system", "get", "Admin", "Runtime diagnostics"),
    // Proxy
    ("/v1", "get", "Proxy", "Gateway directory and diagnostics"),
    ("/v1/", "get", "Proxy", "Gateway directory and diagnostics"),
    ("/v1/models", "get", "Proxy", "OpenAI-format model list"),
    ("/models", "get", "Proxy", "OpenAI-format model list alias"),
    (
        "/v1/models/status",
        "get",
        "Proxy",
        "24h model health, latency and TPS",
    ),
    (
        "/v1/models/info",
        "get",
        "Proxy",
        "24h model health, latency and TPS",
    ),
    (
        "/v1/models/{model}/status",
        "get",
        "Proxy",
        "24h metrics for one model",
    ),
    (
        "/v1/models/{model}/info",
        "get",
        "Proxy",
        "24h metrics for one model",
    ),
    (
        "/models/status",
        "get",
        "Proxy",
        "24h model health, latency and TPS",
    ),
    (
        "/models/info",
        "get",
        "Proxy",
        "24h model health, latency and TPS",
    ),
    (
        "/models/{model}/status",
        "get",
        "Proxy",
        "24h metrics for one model",
    ),
    (
        "/models/{model}/info",
        "get",
        "Proxy",
        "24h metrics for one model",
    ),
    (
        "/v1/chat/completions",
        "post",
        "Proxy",
        "OpenAI chat completions (streaming supported)",
    ),
    (
        "/v1/messages",
        "post",
        "Proxy",
        "Anthropic messages (streaming supported)",
    ),
    (
        "/v1/messages/count_tokens",
        "post",
        "Proxy",
        "Estimate input tokens",
    ),
    // Tools & MCP
    ("/v1/tools/search", "post", "Tools", "Web search"),
    (
        "/v1/tools/fetch",
        "post",
        "Tools",
        "Fetch a URL as readable text",
    ),
    ("/mcp", "post", "Tools", "MCP JSON-RPC server"),
];

fn parameter_names(path: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut rest = path;
    while let Some(start) = rest.find('{') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else {
            break;
        };
        names.push(after[..end].to_string());
        rest = &after[end + 1..];
    }
    names
}

pub fn spec_json() -> Value {
    let mut paths: Map<String, Value> = Map::new();

    for (path, method, tag, summary) in ROUTES {
        let entry = paths
            .entry((*path).to_string())
            .or_insert_with(|| json!({}));

        let parameters: Vec<Value> = parameter_names(path)
            .into_iter()
            .map(|name| {
                json!({
                    "name": name,
                    "in": "path",
                    "required": true,
                    "schema": { "type": "string" },
                })
            })
            .collect();

        let mut operation = json!({
            "tags": [tag],
            "summary": summary,
            "responses": {
                "200": { "description": "OK" },
                "400": { "description": "Bad request" },
                "401": { "description": "Unauthorized" },
            },
        });
        if !parameters.is_empty() {
            operation["parameters"] = json!(parameters);
        }
        if matches!(*method, "post" | "patch" | "put") {
            operation["requestBody"] = json!({
                "content": {
                    "application/json": { "schema": { "type": "object" } }
                }
            });
        }

        entry[*method] = operation;
    }

    json!({
        "openapi": "3.1.0",
        "info": {
            "title": "Neko-Router API Gateway",
            "version": "1.0.0",
            "description": "Ultra-low latency AI Gateway & Router for OpenAI and Anthropic compatible endpoints.",
        },
        "servers": [{ "url": "/" }],
        "tags": [
            { "name": "System", "description": "Health and diagnostics" },
            { "name": "Auth", "description": "Multi-user authentication and setup" },
            { "name": "Users", "description": "Dashboard user accounts" },
            { "name": "Invites", "description": "Invite codes" },
            { "name": "Keys", "description": "Client access keys" },
            { "name": "Router Keys", "description": "Router integration keys" },
            { "name": "Upstreams", "description": "Upstream provider and key pool management" },
            { "name": "Upstream OAuth", "description": "Provider OAuth and device flows" },
            { "name": "API Providers", "description": "BandelBanget provider cards" },
            { "name": "Playground", "description": "Dashboard chat testing" },
            { "name": "Models", "description": "Model catalog and aliases" },
            { "name": "Telemetry", "description": "Usage, latency and logs" },
            { "name": "Admin", "description": "Settings, cache and database management" },
            { "name": "Proxy", "description": "AI proxy endpoints (OpenAI & Anthropic)" },
            { "name": "Tools", "description": "Web search, fetch and MCP" },
        ],
        "components": {
            "securitySchemes": {
                "bearerAuth": { "type": "http", "scheme": "bearer" },
                "sessionCookie": { "type": "apiKey", "in": "cookie", "name": "session" },
            }
        },
        "paths": paths,
    })
}

pub fn openapi() -> OpenApi {
    serde_json::from_value(spec_json()).expect("the generated OpenAPI document is valid")
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.route(
        "/swagger",
        web::get().to(|| async {
            actix_web::HttpResponse::MovedPermanently()
                .insert_header(("Location", "/swagger/"))
                .finish()
        }),
    )
    .service(SwaggerUi::new("/swagger/{_:.*}").url("/swagger/openapi.json", openapi()));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spec_contains_every_registered_route() {
        let spec = spec_json();
        let paths = spec["paths"].as_object().unwrap();
        assert!(paths.contains_key("/health"));
        assert!(paths.contains_key("/v1/chat/completions"));
        assert!(paths.contains_key("/api/keys"));
        assert_eq!(paths["/api/keys"]["get"]["tags"][0], "Keys");
        assert_eq!(paths["/api/keys"]["post"]["tags"][0], "Keys");
    }

    #[test]
    fn path_parameters_are_extracted() {
        assert_eq!(parameter_names("/api/users/{id}"), vec!["id"]);
        assert_eq!(
            parameter_names("/api/upstreams/{id}/keys/{keyId}/test"),
            vec!["id", "keyId"]
        );
        assert!(parameter_names("/health").is_empty());
    }

    #[test]
    fn document_deserializes_into_utoipa() {
        let _ = openapi();
    }
}
