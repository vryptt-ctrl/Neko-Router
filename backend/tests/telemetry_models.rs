use actix_web::{test, web, App};
use neko_router::app;
use neko_router::config::Config;
use neko_router::platform::db::Databases;
use neko_router::platform::util::now_ms;
use neko_router::state::AppState;
use serde_json::Value;

macro_rules! seeded_app {
    () => {{
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        config.setup_token = String::new();
        config.jwt_secret = String::new();
        let databases = Databases::initialize(&config).await.unwrap();
        let jwt_secret = neko_router::platform::db::jwt_secret(&databases.read)
            .await
            .unwrap();

        sqlx::query(
            "INSERT INTO api_keys (id, name, key, description, is_active, created_at, last_used_at)
             VALUES ('ak_test', 'Test', 'nr-api-test', 'desc', 1, 1, NULL)",
        )
        .execute(&databases.write)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO upstream_keys
             (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
              round_robin, weight, follow_upstream, created_at, updated_at)
             VALUES ('up_test', 'openai', 'Test Upstream', NULL, 'sk-upstream', '[]',
                     '[{\"id\":\"gpt-test\",\"name\":\"Test Model\",\"enabled\":true}]',
                     NULL, 1, 1, 1, 0, 1, 1)",
        )
        .execute(&databases.write)
        .await
        .unwrap();

        let now = now_ms();
        sqlx::query(
            "INSERT INTO telemetry_logs
             (id, client_key_id, client_key_name, upstream_key_id, provider, endpoint, model,
              prompt_tokens, completion_tokens, cached_tokens, total_tokens, status_code,
              duration_ms, is_streaming, error_message, created_at)
             VALUES ('log_1', NULL, NULL, 'up_test', 'openai', '/v1/chat/completions', 'gpt-test',
                     10, 5, 0, 15, 200, 100, 0, NULL, ?)",
        )
        .bind(now)
        .execute(&databases.write)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO usage_stats
             (id, client_key_id, client_key_name, provider, model, requests, success_requests,
              prompt_tokens, completion_tokens, cached_tokens, total_tokens, total_duration_ms,
              first_at, last_at)
             VALUES ('stat_1', NULL, NULL, 'openai', 'gpt-test', 1, 1, 10, 5, 0, 15, 100, ?, ?)",
        )
        .bind(now)
        .bind(now)
        .execute(&databases.write)
        .await
        .unwrap();

        let state = web::Data::new(AppState::new(config, databases.clone(), jwt_secret));
        let app = test::init_service(App::new().app_data(state).configure(app::configure)).await;
        (dir, databases, app)
    }};
}

#[actix_web::test]
async fn telemetry_reads_are_served() {
    let (_dir, _db, app) = seeded_app!();

    let req = test::TestRequest::get()
        .uri("/api/telemetry/stats?hours=24")
        .insert_header(("Authorization", "Bearer nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["totalRequests"], 1);
    assert_eq!(body["successRequests"], 1);
    assert_eq!(body["totalTokens"], 15);
    assert_eq!(body["modelStats"].as_array().unwrap().len(), 1);
    assert!(body["estimatedCost"].as_f64().unwrap() > 0.0);

    let req = test::TestRequest::get()
        .uri("/api/telemetry/logs?limit=10")
        .insert_header(("Authorization", "Bearer nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["logs"].as_array().unwrap().len(), 1);
    assert_eq!(body["logs"][0]["model"], "gpt-test");
    assert_eq!(body["logs"][0]["isStreaming"], 0);

    let req = test::TestRequest::get()
        .uri("/api/telemetry/tool-logs")
        .insert_header(("Authorization", "Bearer nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert!(body["logs"].as_array().unwrap().is_empty());

    // Unauthenticated telemetry access is rejected.
    let req = test::TestRequest::get()
        .uri("/api/telemetry/stats")
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 401);
}

#[actix_web::test]
async fn model_catalog_merges_metrics_and_all_time_stats() {
    let (_dir, _db, app) = seeded_app!();

    let req = test::TestRequest::get().uri("/api/models").to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;

    assert_eq!(body["success"], true);
    assert_eq!(body["stats"]["total_models"], 1);
    assert_eq!(body["stats"]["operational_models"], 1);
    assert_eq!(body["stats"]["requests_24h"], 1);
    assert_eq!(body["stats"]["total_tokens_24h"], 15);

    let model = &body["models"][0];
    assert_eq!(model["id"], "gpt-test");
    assert_eq!(model["name"], "Test Model");
    assert_eq!(model["status"], "operational");
    assert_eq!(model["summary_24h"]["total_requests"], 1);
    assert_eq!(model["summary_24h"]["success_rate"], 100.0);
    assert_eq!(model["all_time"]["total_requests"], 1);
    assert_eq!(model["all_time"]["total_tokens"], 15);

    // Filtering by client key requires authentication.
    let req = test::TestRequest::get()
        .uri("/api/models?keyId=ck_x")
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 401);
}

#[actix_web::test]
async fn admin_reads_are_served() {
    let (_dir, _db, app) = seeded_app!();

    let req = test::TestRequest::get()
        .uri("/api/admin/settings/optimizations")
        .insert_header(("Authorization", "Bearer nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["cacheEnabled"], true);
    assert_eq!(body["modelPrefixEnabled"], true);

    let req = test::TestRequest::get()
        .uri("/api/admin/system")
        .insert_header(("x-api-key", "nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["version"], "1.0.0");
    assert!(body["dbSizeBytes"].as_i64().unwrap() > 0);

    let req = test::TestRequest::get()
        .uri("/api/admin/system")
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 401);
}
