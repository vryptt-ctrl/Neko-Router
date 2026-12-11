use actix_web::dev::ServerHandle;
use actix_web::{test, web, App, HttpResponse, HttpServer};
use neko_router::app;
use neko_router::config::Config;
use neko_router::features::proxy::routing::{
    filter_self_referencing_upstreams, select_upstream_candidates, SelectionError,
};
use neko_router::platform::db::Databases;
use neko_router::state::AppState;
use serde_json::{json, Value};

async fn mock_chat(body: web::Json<Value>) -> HttpResponse {
    if body.get("fail").and_then(Value::as_bool).unwrap_or(false) {
        return HttpResponse::InternalServerError()
            .json(json!({ "error": { "message": "upstream exploded" } }));
    }

    let is_stream = body.get("stream").and_then(Value::as_bool).unwrap_or(false);

    if is_stream {
        HttpResponse::Ok().content_type("text/event-stream").body(
            "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"hi\"}}]}\n\n\
             data: {\"choices\":[],\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":2,\"total_tokens\":5}}\n\n\
             data: [DONE]\n\n",
        )
    } else {
        HttpResponse::Ok().json(json!({
            "id": "chatcmpl-1",
            "object": "chat.completion",
            "choices": [{
                "index": 0,
                "message": { "role": "assistant", "content": "hello" },
                "finish_reason": "stop"
            }],
            "usage": { "prompt_tokens": 3, "completion_tokens": 5, "total_tokens": 8 }
        }))
    }
}

async fn mock_messages(body: web::Json<Value>) -> HttpResponse {
    let is_stream = body.get("stream").and_then(Value::as_bool).unwrap_or(false);

    if is_stream {
        HttpResponse::Ok().content_type("text/event-stream").body(
            "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":4,\"cache_read_input_tokens\":1}}}\n\n\
             event: message_delta\ndata: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":6}}\n\n\
             event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
        )
    } else {
        HttpResponse::Ok().json(json!({
            "id": "msg_1",
            "type": "message",
            "role": "assistant",
            "content": [{ "type": "text", "text": "hello" }],
            "usage": {
                "input_tokens": 4,
                "output_tokens": 6,
                "cache_read_input_tokens": 1
            }
        }))
    }
}

async fn mock_codex(body: web::Json<Value>) -> HttpResponse {
    if body.to_string().contains("stream me") {
        HttpResponse::Ok().content_type("text/event-stream").body(
            "data: {\"type\":\"response.output_text.delta\",\"delta\":\"hi\"}\n\n\
             data: {\"type\":\"response.completed\",\"response\":{\"usage\":{\"input_tokens\":3,\"output_tokens\":2}}}\n\n",
        )
    } else {
        HttpResponse::Ok().json(json!({
            "id": "resp_1",
            "output": [{ "content": [{ "type": "output_text", "text": "codex hello" }] }],
            "usage": { "input_tokens": 3, "output_tokens": 2 }
        }))
    }
}

fn start_mock_upstream() -> (ServerHandle, String) {
    let server = HttpServer::new(|| {
        App::new()
            .route("/v1/chat/completions", web::post().to(mock_chat))
            .route("/v1/messages", web::post().to(mock_messages))
            .route("/v1", web::post().to(mock_codex))
    })
    .workers(1)
    .bind(("127.0.0.1", 0))
    .unwrap();

    let address = server.addrs()[0];
    let running = server.run();
    let handle = running.handle();
    tokio::spawn(running);

    (handle, format!("http://{address}/v1"))
}

macro_rules! seeded_app {
    () => {{
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        config.jwt_secret = String::new();
        let databases = Databases::initialize(&config).await.unwrap();
        let jwt_secret = neko_router::platform::db::jwt_secret(&databases.read).await.unwrap();

        sqlx::query(
            "INSERT INTO upstream_keys
             (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
              round_robin, weight, follow_upstream, created_at, updated_at)
             VALUES ('up_test', 'openai', 'Test', NULL, 'sk-up',
                     '[{\"id\":\"k1\",\"name\":\"K1\",\"key\":\"sk-up\",\"isActive\":true}]',
                     '[{\"id\":\"m1\",\"enabled\":true},{\"id\":\"m2\",\"enabled\":false}]',
                     NULL, 1, 1, 1, 0, 1, 1)",
        )
        .execute(&databases.write)
        .await
        .unwrap();

        for (id, key, allowed) in [
            ("ck_allowed", "sk-neko-allowed", "[\"up_test\"]"),
            ("ck_none", "sk-neko-none", "[]"),
        ] {
            sqlx::query(
                "INSERT INTO client_keys
                 (id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
                  allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at)
                 VALUES (?, NULL, ?, ?, 1, NULL, NULL, 0, ?, 1, 0, 1, NULL)",
            )
            .bind(id)
            .bind(id)
            .bind(key)
            .bind(allowed)
            .execute(&databases.write)
            .await
            .unwrap();
        }

        let state = web::Data::new(AppState::new(config, databases.clone(), jwt_secret));
        let app = test::init_service(App::new().app_data(state.clone()).configure(app::configure)).await;
        (dir, databases, state, app)
    }};
}

#[actix_web::test]
async fn models_list_is_public_and_respects_client_keys() {
    let (_dir, _db, _state, app) = seeded_app!();

    let req = test::TestRequest::get().uri("/v1/models").to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["object"], "list");
    let ids: Vec<&str> = body["data"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|model| model["id"].as_str())
        .collect();
    assert_eq!(ids, vec!["m1"]);

    // Invalid key: rejected with the OpenAI envelope and explicit null param.
    let req = test::TestRequest::get()
        .uri("/v1/models")
        .insert_header(("Authorization", "Bearer not-a-key"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 401);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["error"]["code"], "invalid_api_key");
    assert!(body["error"].get("param").unwrap().is_null());

    // Key allowed on the provider sees the model.
    let req = test::TestRequest::get()
        .uri("/v1/models")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["data"].as_array().unwrap().len(), 1);

    // Key with no allowed providers sees nothing.
    let req = test::TestRequest::get()
        .uri("/v1/models")
        .insert_header(("x-api-key", "sk-neko-none"))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert!(body["data"].as_array().unwrap().is_empty());
}

#[actix_web::test]
async fn chat_completions_proxies_non_stream_and_stream() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();

    sqlx::query("UPDATE upstream_keys SET base_url = ? WHERE id = 'up_test'")
        .bind(&base_url)
        .execute(&db.write)
        .await
        .unwrap();

    // Non-streaming: JSON is forwarded and usage is returned untouched.
    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(json!({
            "model": "m1",
            "messages": [{ "role": "user", "content": "hi" }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(res.headers().get("x-cache-status").unwrap(), "MISS");
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["usage"]["total_tokens"], 8);
    assert_eq!(body["choices"][0]["message"]["content"], "hello");

    // Streaming: SSE chunks pass through byte-identical.
    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("x-api-key", "sk-neko-allowed"))
        .set_json(json!({
            "model": "m1",
            "stream": true,
            // Distinct messages: the exact cache does not key on `stream`.
            "messages": [{ "role": "user", "content": "stream me" }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(
        res.headers().get("content-type").unwrap(),
        "text/event-stream"
    );
    let body = test::read_body(res).await;
    let text = String::from_utf8_lossy(&body);
    assert!(text.contains("data: [DONE]"));
    assert!(text.contains("\"total_tokens\":5"));

    server.stop(true).await;
}

#[actix_web::test]
async fn openai_request_bridges_to_anthropic_upstream() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();
    let anthropic_base = base_url.trim_end_matches("/v1").to_string();

    sqlx::query("UPDATE upstream_keys SET is_active = 0 WHERE id = 'up_test'")
        .execute(&db.write)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_anth', 'anthropic', 'Anth', NULL, 'sk-anth', '[]',
                 '[{\"id\":\"claude-m\",\"enabled\":true}]', ?, 1, 1, 1, 0, 1, 1)",
    )
    .bind(&anthropic_base)
    .execute(&db.write)
    .await
    .unwrap();
    sqlx::query("UPDATE client_keys SET allowed_providers = ? WHERE id = 'ck_allowed'")
        .bind("[\"up_anth\"]")
        .execute(&db.write)
        .await
        .unwrap();

    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(json!({
            "model": "claude-m",
            "messages": [{ "role": "user", "content": "hi" }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["object"], "chat.completion");
    assert_eq!(body["choices"][0]["message"]["content"], "hello");
    assert_eq!(body["usage"]["prompt_tokens"], 4);
    assert_eq!(body["usage"]["completion_tokens"], 6);

    server.stop(true).await;
}

#[actix_web::test]
async fn anthropic_request_bridges_to_openai_upstream() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();

    sqlx::query("UPDATE upstream_keys SET base_url = ? WHERE id = 'up_test'")
        .bind(&base_url)
        .execute(&db.write)
        .await
        .unwrap();

    let payload = json!({
        "model": "m1",
        "max_tokens": 10,
        "messages": [{ "role": "user", "content": "hi" }]
    });

    let req = test::TestRequest::post()
        .uri("/v1/messages")
        .insert_header(("x-api-key", "sk-neko-allowed"))
        .set_json(payload.clone())
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["type"], "message");
    assert_eq!(body["content"][0]["text"], "hello");
    assert_eq!(body["usage"]["input_tokens"], 3);
    assert_eq!(body["usage"]["output_tokens"], 5);
    assert_eq!(body["stop_reason"], "end_turn");

    // Streaming bridge: OpenAI SSE is translated into Anthropic events.
    let mut stream_payload = payload;
    stream_payload["stream"] = json!(true);
    stream_payload["messages"] = json!([{ "role": "user", "content": "stream me" }]);
    let req = test::TestRequest::post()
        .uri("/v1/messages")
        .insert_header(("x-api-key", "sk-neko-allowed"))
        .set_json(stream_payload)
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(
        res.headers().get("content-type").unwrap(),
        "text/event-stream"
    );
    let bytes = test::read_body(res).await;
    let text = String::from_utf8_lossy(&bytes);
    assert!(text.contains("event: message_start"), "{text}");
    assert!(text.contains("event: content_block_delta"), "{text}");
    assert!(text.contains("event: message_stop"), "{text}");

    server.stop(true).await;
}

#[actix_web::test]
async fn retryable_native_error_falls_back_to_cross_format_bridge() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();
    let anthropic_base = base_url.trim_end_matches("/v1").to_string();

    sqlx::query("UPDATE upstream_keys SET base_url = ? WHERE id = 'up_test'")
        .bind(&base_url)
        .execute(&db.write)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_anth', 'anthropic', 'Anth', NULL, 'sk-anth', '[]',
                 '[{\"id\":\"claude-m\",\"enabled\":true}]', ?, 1, 1, 1, 0, 1, 1)",
    )
    .bind(&anthropic_base)
    .execute(&db.write)
    .await
    .unwrap();
    sqlx::query("UPDATE client_keys SET allowed_providers = ? WHERE id = 'ck_allowed'")
        .bind("[\"up_test\",\"up_anth\"]")
        .execute(&db.write)
        .await
        .unwrap();

    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(json!({
            "model": "m1",
            "fail": true,
            "messages": [{ "role": "user", "content": "hi" }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["choices"][0]["message"]["content"], "hello");

    server.stop(true).await;
}

#[actix_web::test]
async fn codex_upstream_transforms_request_and_response() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();

    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_codex', 'openai', 'Codex', NULL, 'sk-codex', '[]',
                 '[{\"id\":\"codex-m\",\"enabled\":true}]', ?, 1, 1, 1, 0, 1, 1)",
    )
    .bind(&base_url)
    .execute(&db.write)
    .await
    .unwrap();
    sqlx::query("UPDATE client_keys SET allowed_providers = ? WHERE id = 'ck_allowed'")
        .bind("[\"up_codex\"]")
        .execute(&db.write)
        .await
        .unwrap();

    // Non-streaming: Codex Responses JSON is reshaped to a chat completion.
    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(json!({
            "model": "codex-m",
            "messages": [{ "role": "user", "content": "hello" }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["choices"][0]["message"]["content"], "codex hello");
    assert_eq!(body["usage"]["total_tokens"], 5);

    // Streaming: Codex Responses SSE becomes OpenAI chat chunks + [DONE].
    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(json!({
            "model": "codex-m",
            "stream": true,
            "messages": [{ "role": "user", "content": "stream me" }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let bytes = test::read_body(res).await;
    let text = String::from_utf8_lossy(&bytes);
    assert!(text.contains("\"content\":\"hi\""), "{text}");
    assert!(text.contains("data: [DONE]"), "{text}");

    server.stop(true).await;
}

#[actix_web::test]
async fn model_status_lists_metrics_and_filters() {
    let (_dir, _db, _state, app) = seeded_app!();

    let req = test::TestRequest::get()
        .uri("/v1/models/status")
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["object"], "list");
    assert_eq!(body["window"], "24h");
    assert_eq!(body["window_seconds"], 86400);
    assert_eq!(body["total_models"], 1);
    assert_eq!(body["data"][0]["id"], "m1");
    assert_eq!(body["data"][0]["status"], "idle");
    assert!(body["timestamp"].as_str().unwrap().ends_with('Z'));

    let req = test::TestRequest::get()
        .uri("/models/status?model=m1")
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    let req = test::TestRequest::get()
        .uri("/v1/models/status?model=nope")
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 404);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["error"]["code"], "model_not_found");
    assert_eq!(body["error"]["param"], "model");
}

#[actix_web::test]
async fn large_request_bodies_are_not_rejected_with_413() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();

    sqlx::query("UPDATE upstream_keys SET base_url = ? WHERE id = 'up_test'")
        .bind(&base_url)
        .execute(&db.write)
        .await
        .unwrap();

    // ~1 MB of input: above actix's 256 KB Bytes limit and far below the
    // configured 128 MB ceiling.
    let big = "x".repeat(1024 * 1024);

    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(json!({
            "model": "m1",
            "messages": [{ "role": "user", "content": big.clone() }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(
        res.status().as_u16(),
        200,
        "large chat body must be accepted"
    );

    let req = test::TestRequest::post()
        .uri("/v1/messages")
        .insert_header(("x-api-key", "sk-neko-allowed"))
        .set_json(json!({
            "model": "claude-m",
            "max_tokens": 8,
            "messages": [{ "role": "user", "content": big }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    // No Anthropic upstream is configured here, but the body itself must not
    // be rejected with 413 by the HTTP layer.
    assert_ne!(res.status().as_u16(), 413);

    server.stop(true).await;
}

#[actix_web::test]
async fn cached_response_is_replayed_after_upstream_is_gone() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();

    sqlx::query("UPDATE upstream_keys SET base_url = ? WHERE id = 'up_test'")
        .bind(&base_url)
        .execute(&db.write)
        .await
        .unwrap();

    let payload = json!({
        "model": "m1",
        "messages": [{ "role": "user", "content": "cache me" }]
    });

    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(payload.clone())
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(res.headers().get("x-cache-status").unwrap(), "MISS");
    let first: Value = test::read_body_json(res).await;

    // Upstream is gone: the exact cache must still answer.
    server.stop(true).await;

    let req = test::TestRequest::post()
        .uri("/v1/chat/completions")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(payload)
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(res.headers().get("x-cache-status").unwrap(), "HIT");
    let second: Value = test::read_body_json(res).await;
    assert_eq!(first, second);
}

#[actix_web::test]
async fn messages_proxies_non_stream_stream_and_counts_tokens() {
    let (_dir, db, _state, app) = seeded_app!();
    let (server, base_url) = start_mock_upstream();
    let anthropic_base = base_url.trim_end_matches("/v1").to_string();

    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_anth', 'anthropic', 'Anth', NULL, 'sk-anth', '[]',
                 '[{\"id\":\"claude-m\",\"enabled\":true}]', ?, 1, 1, 1, 0, 1, 1)",
    )
    .bind(&anthropic_base)
    .execute(&db.write)
    .await
    .unwrap();
    sqlx::query("UPDATE client_keys SET allowed_providers = ? WHERE id = 'ck_allowed'")
        .bind("[\"up_test\",\"up_anth\"]")
        .execute(&db.write)
        .await
        .unwrap();

    let body = json!({
        "model": "claude-m",
        "max_tokens": 10,
        "messages": [{ "role": "user", "content": "hi" }]
    });

    let req = test::TestRequest::post()
        .uri("/v1/messages")
        .insert_header(("x-api-key", "sk-neko-allowed"))
        .set_json(body.clone())
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let response: Value = test::read_body_json(res).await;
    assert_eq!(response["content"][0]["text"], "hello");
    assert_eq!(response["usage"]["input_tokens"], 4);

    // Token counting endpoint (Claude Code compatibility).
    let req = test::TestRequest::post()
        .uri("/v1/messages/count_tokens")
        .insert_header(("Authorization", "Bearer sk-neko-allowed"))
        .set_json(body.clone())
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let response: Value = test::read_body_json(res).await;
    assert!(response["input_tokens"].as_i64().unwrap() > 0);

    // Streaming Anthropic SSE passthrough.
    let mut stream_body = body;
    stream_body["stream"] = json!(true);
    let req = test::TestRequest::post()
        .uri("/v1/messages")
        .insert_header(("x-api-key", "sk-neko-allowed"))
        .set_json(stream_body)
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(
        res.headers().get("content-type").unwrap(),
        "text/event-stream"
    );
    let bytes = test::read_body(res).await;
    let text = String::from_utf8_lossy(&bytes);
    assert!(text.contains("event: message_start"));
    assert!(text.contains("event: message_stop"));

    server.stop(true).await;
}

#[actix_web::test]
async fn routing_selects_by_model_and_permissions() {
    let (_dir, db, state, _app) = seeded_app!();

    let active =
        neko_router::features::providers::repo::list_active_by_provider(&db.read, "openai")
            .await
            .unwrap();

    let result =
        select_upstream_candidates(&state.router, &active, "openai", Some("m1"), None, 3, true);
    assert_eq!(result.upstreams.len(), 1);
    assert_eq!(result.upstreams[0].id, "up_test");

    let result =
        select_upstream_candidates(&state.router, &active, "openai", Some("m2"), None, 3, true);
    assert_eq!(result.error, Some(SelectionError::ModelNotEnabled));

    let none_key = neko_router::features::keys::repo::find_client_key(&db.read, "ck_none")
        .await
        .unwrap()
        .unwrap();
    let result = select_upstream_candidates(
        &state.router,
        &active,
        "openai",
        Some("m1"),
        Some(&none_key),
        3,
        true,
    );
    assert_eq!(result.error, Some(SelectionError::NoAllowedProviders));
}

#[actix_web::test]
async fn self_referencing_upstream_is_blocked() {
    let (_dir, db, state, _app) = seeded_app!();

    let base = format!("http://localhost:{}/v1", state.config.port);
    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_self', 'openai', 'Self', NULL, 'sk-self', '[]', '[]', ?, 1, 1, 1, 0, 1, 1)",
    )
    .bind(base)
    .execute(&db.write)
    .await
    .unwrap();

    let active =
        neko_router::features::providers::repo::list_active_by_provider(&db.read, "openai")
            .await
            .unwrap();

    let mut headers = actix_web::http::header::HeaderMap::new();
    headers.insert(
        actix_web::http::header::HOST,
        format!("localhost:{}", state.config.port).parse().unwrap(),
    );

    let (allowed, blocked) =
        filter_self_referencing_upstreams(active, Some(&headers), &state.config);
    assert!(blocked.iter().any(|upstream| upstream.id == "up_self"));
    assert!(!allowed.iter().any(|upstream| upstream.id == "up_self"));
}

#[actix_web::test]
async fn round_robin_advances_only_on_real_selection() {
    let (_dir, db, state, _app) = seeded_app!();

    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_second', 'openai', 'Second', NULL, 'sk-second', '[]',
                 '[{\"id\":\"m1\",\"enabled\":true}]', NULL, 1, 1, 1, 0, 1, 1)",
    )
    .execute(&db.write)
    .await
    .unwrap();

    let active =
        neko_router::features::providers::repo::list_active_by_provider(&db.read, "openai")
            .await
            .unwrap();
    assert_eq!(active.len(), 2);

    // Previews never advance the rotation counter.
    let first =
        select_upstream_candidates(&state.router, &active, "openai", Some("m1"), None, 2, true);
    let second =
        select_upstream_candidates(&state.router, &active, "openai", Some("m1"), None, 2, true);
    assert_eq!(first.upstreams[0].id, second.upstreams[0].id);

    let first =
        select_upstream_candidates(&state.router, &active, "openai", Some("m1"), None, 2, false);
    let second =
        select_upstream_candidates(&state.router, &active, "openai", Some("m1"), None, 2, false);
    assert_ne!(first.upstreams[0].id, second.upstreams[0].id);
}
