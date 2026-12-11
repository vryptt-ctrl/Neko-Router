use actix_web::{http::header, test, web, App};
use neko_router::app;
use neko_router::config::Config;
use neko_router::db::Databases;
use neko_router::state::AppState;
use neko_router::util::now_ms;
use serde_json::{json, Value};

macro_rules! test_app {
    () => {{
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        config.setup_token = String::new();
        config.jwt_secret = String::new();
        let databases = Databases::initialize(&config).await.unwrap();
        let jwt_secret = neko_router::db::jwt_secret(&databases.read).await.unwrap();
        let state = web::Data::new(AppState::new(config, databases.clone(), jwt_secret));
        let app = test::init_service(App::new().app_data(state).configure(app::configure)).await;
        (dir, databases, app)
    }};
}

fn cookie_of(response: &actix_web::dev::ServiceResponse) -> String {
    response
        .headers()
        .get(header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string()
}

macro_rules! owner_session {
    ($app:expr) => {{
        let req = test::TestRequest::post()
            .uri("/api/auth/setup")
            .set_json(json!({ "username": "owner", "password": "password123" }))
            .to_request();
        let res = test::call_service(&$app, req).await;
        assert_eq!(res.status().as_u16(), 200);
        cookie_of(&res)
    }};
}

#[actix_web::test]
async fn invite_create_list_and_revoke() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/invites")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "role": "admin", "expiresInHours": 24 }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["success"], true);
    assert!(body["code"].as_str().unwrap().len() > 20);
    assert_eq!(body["invite"]["status"], "active");
    let invite_id = body["invite"]["id"].as_str().unwrap().to_string();

    let req = test::TestRequest::get()
        .uri("/api/invites")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["invites"].as_array().unwrap().len(), 1);
    assert_eq!(body["invites"][0]["createdByName"], "owner");

    let req = test::TestRequest::delete()
        .uri(&format!("/api/invites/{invite_id}"))
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
}

#[actix_web::test]
async fn model_alias_crud() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/model-aliases")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "alias": "my-alias", "target": "gpt-4o" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["success"], true);
    assert_eq!(body["alias"]["enabled"], 1);

    // Invalid alias pattern is rejected (must be at least 2 characters).
    let req = test::TestRequest::post()
        .uri("/api/model-aliases")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "alias": "a", "target": "gpt-4o" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);

    let req = test::TestRequest::patch()
        .uri("/api/model-aliases/my-alias")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "enabled": false, "target": "gpt-4o-mini" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["alias"]["enabled"], 0);
    assert_eq!(body["alias"]["target"], "gpt-4o-mini");

    let req = test::TestRequest::delete()
        .uri("/api/model-aliases/my-alias")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    // Already gone.
    let req = test::TestRequest::delete()
        .uri("/api/model-aliases/my-alias")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 404);
}

#[actix_web::test]
async fn model_context_override_crud() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::get()
        .uri("/api/model-context-overrides")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["overrides"], json!([]));

    let req = test::TestRequest::put()
        .uri("/api/model-context-overrides")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({
            "pattern": "OpenAI/GPT-4o",
            "contextWindow": 64_000,
            "maxOutputTokens": 8_192,
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["override"]["pattern"], "openai/gpt-4o");
    assert_eq!(body["override"]["contextWindow"], 64_000);
    assert_eq!(body["override"]["maxOutputTokens"], 8_192);

    // Out-of-range windows are rejected.
    let req = test::TestRequest::put()
        .uri("/api/model-context-overrides")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "pattern": "x", "contextWindow": 10 }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);

    let req = test::TestRequest::delete()
        .uri("/api/model-context-overrides?pattern=openai%2Fgpt-4o")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    let req = test::TestRequest::delete()
        .uri("/api/model-context-overrides?pattern=openai%2Fgpt-4o")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 404);
}

#[actix_web::test]
async fn router_key_crud_and_rotation() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/router-keys")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "name": "Integration", "customKey": "first" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["key"]["key"], "nr-api-first");
    let id = body["key"]["id"].as_str().unwrap().to_string();

    let req = test::TestRequest::patch()
        .uri(&format!("/api/router-keys/{id}"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "name": "Renamed" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    let req = test::TestRequest::patch()
        .uri(&format!("/api/router-keys/{id}/toggle"))
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["isActive"], false);

    let req = test::TestRequest::post()
        .uri(&format!("/api/router-keys/{id}/rotate"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "customKey": "rotated" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["key"], "nr-api-rotated");
    assert_eq!(body["message"], "Router API key rotated successfully");

    let req = test::TestRequest::get()
        .uri("/api/router-keys")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["keys"][0]["name"], "Renamed");
    // Short keys are displayed in full (the 18-char threshold is not exceeded).
    assert_eq!(body["keys"][0]["displayKey"], "nr-api-rotated");

    let req = test::TestRequest::post()
        .uri("/api/router-keys/batch-delete")
        .insert_header(("Cookie", cookie))
        .set_json(json!({ "ids": [id] }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["deletedCount"], 1);
}

#[actix_web::test]
async fn user_management_and_self_guard() {
    let (_dir, _db, app) = test_app!();
    let owner_cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/invites")
        .insert_header(("Cookie", owner_cookie.clone()))
        .set_json(json!({}))
        .to_request();
    let res = test::call_service(&app, req).await;
    let invite: Value = test::read_body_json(res).await;
    let code = invite["code"].as_str().unwrap().to_string();

    let req = test::TestRequest::post()
        .uri("/api/auth/register")
        .set_json(json!({ "inviteCode": code, "username": "member", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let member: Value = test::read_body_json(res).await;
    let member_id = member["user"]["id"].as_str().unwrap().to_string();

    // Deactivate the member.
    let req = test::TestRequest::patch()
        .uri(&format!("/api/users/{member_id}"))
        .insert_header(("Cookie", owner_cookie.clone()))
        .set_json(json!({ "isActive": false }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["user"]["isActive"], false);

    // Reset password.
    let req = test::TestRequest::post()
        .uri(&format!("/api/users/{member_id}/reset-password"))
        .insert_header(("Cookie", owner_cookie.clone()))
        .set_json(json!({ "newPassword": "newpassword123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    // Cannot delete yourself.
    let me: Value = {
        let req = test::TestRequest::get()
            .uri("/api/auth/me")
            .insert_header(("Cookie", owner_cookie.clone()))
            .to_request();
        let res = test::call_service(&app, req).await;
        test::read_body_json(res).await
    };
    let owner_id = me["user"]["id"].as_str().unwrap().to_string();
    let req = test::TestRequest::delete()
        .uri(&format!("/api/users/{owner_id}"))
        .insert_header(("Cookie", owner_cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);

    let req = test::TestRequest::delete()
        .uri(&format!("/api/users/{member_id}"))
        .insert_header(("Cookie", owner_cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
}

#[actix_web::test]
async fn client_key_crud_and_ops() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    // Create with an auto-created default parent router key.
    let req = test::TestRequest::post()
        .uri("/api/keys")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "name": "My Key" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    let id = body["key"]["id"].as_str().unwrap().to_string();
    assert!(body["key"]["key"].as_str().unwrap().starts_with("sk-neko-"));
    assert_eq!(body["key"]["apiKeyName"], "Default API Key");
    assert_eq!(body["key"]["isActive"], 1);

    // Update limits and active state.
    let req = test::TestRequest::patch()
        .uri(&format!("/api/keys/{id}"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "isActive": false, "tokenLimit": 1000 }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["key"]["isActive"], 0);
    assert_eq!(body["key"]["tokenLimit"], 1000);

    // Adjust and reset quota.
    let req = test::TestRequest::post()
        .uri(&format!("/api/keys/{id}/adjust-quota"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "deltaUsedTokens": 50 }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["key"]["usedTokens"], 50);

    let req = test::TestRequest::post()
        .uri(&format!("/api/keys/{id}/reset-quota"))
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    // Toggle a provider on.
    let req = test::TestRequest::post()
        .uri(&format!("/api/keys/{id}/toggle-provider"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "providerId": "up_test", "allowed": true }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["allowedProviders"], json!(["up_test"]));

    // Rotate to a custom key.
    let req = test::TestRequest::post()
        .uri(&format!("/api/keys/{id}/rotate"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "customKey": "rotated" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["key"], "sk-neko-rotated");

    // A second key cannot reuse the same key string.
    let req = test::TestRequest::post()
        .uri("/api/keys")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "name": "Second", "customKey": "second" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let second: Value = test::read_body_json(res).await;
    let second_id = second["key"]["id"].as_str().unwrap().to_string();

    let req = test::TestRequest::post()
        .uri(&format!("/api/keys/{second_id}/rotate"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "customKey": "rotated" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);

    // Quota reset is visible in the list.
    let req = test::TestRequest::get()
        .uri("/api/keys")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    let listed = body["keys"]
        .as_array()
        .unwrap()
        .iter()
        .find(|key| key["id"] == id)
        .unwrap();
    assert_eq!(listed["usedTokens"], 0);

    let req = test::TestRequest::post()
        .uri("/api/keys/batch-delete")
        .insert_header(("Cookie", cookie))
        .set_json(json!({ "ids": [id, second_id] }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["deletedCount"], 2);
}

#[actix_web::test]
async fn upstream_crud() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    // A non-follow upstream requires at least one key.
    let req = test::TestRequest::post()
        .uri("/api/upstreams")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "provider": "openai", "name": "No Keys" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);

    let req = test::TestRequest::post()
        .uri("/api/upstreams")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({
            "provider": "openai",
            "name": "My Upstream",
            "keyEntries": [{ "key": "sk-abc" }],
            "models": [{ "id": "m1", "enabled": true }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    let id = body["upstream"]["id"].as_str().unwrap().to_string();
    assert_eq!(body["upstream"]["apiKeys"], json!(["sk-abc"]));
    assert_eq!(body["upstream"]["roundRobin"], true);

    let req = test::TestRequest::patch()
        .uri(&format!("/api/upstreams/{id}"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "name": "Renamed", "models": [{ "id": "m2", "enabled": false }] }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    let req = test::TestRequest::get()
        .uri(&format!("/api/upstreams/{id}"))
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["upstream"]["name"], "Renamed");
    assert_eq!(body["upstream"]["models"][0]["id"], "m2");

    let req = test::TestRequest::delete()
        .uri(&format!("/api/upstreams/{id}"))
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    let req = test::TestRequest::get()
        .uri(&format!("/api/upstreams/{id}"))
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 404);
}

#[actix_web::test]
async fn upstream_key_pool_and_model_toggles() {
    let (_dir, _db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/upstreams")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({
            "provider": "openai",
            "name": "Pool",
            "keyEntries": [{ "key": "sk-abc" }],
            "models": [{ "id": "m1", "enabled": true }]
        }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    let id = body["upstream"]["id"].as_str().unwrap().to_string();

    // Add two keys.
    let req = test::TestRequest::post()
        .uri(&format!("/api/upstreams/{id}/keys"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "keys": ["sk-def", "sk-ghi"] }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["addedCount"], 2);
    assert_eq!(body["totalKeysCount"], 3);
    assert_eq!(body["activeKeysCount"], 3);

    // Toggle one key off.
    let first_key_id: String = {
        let req = test::TestRequest::get()
            .uri(&format!("/api/upstreams/{id}"))
            .insert_header(("Cookie", cookie.clone()))
            .to_request();
        let res = test::call_service(&app, req).await;
        let body: Value = test::read_body_json(res).await;
        body["upstream"]["keyEntries"][0]["id"]
            .as_str()
            .unwrap()
            .to_string()
    };
    let req = test::TestRequest::post()
        .uri(&format!("/api/upstreams/{id}/keys/toggle"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "keyId": first_key_id, "isActive": false }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["isActive"], false);
    assert_eq!(body["activeKeysCount"], 2);

    // Disable all, then delete one.
    let req = test::TestRequest::post()
        .uri(&format!("/api/upstreams/{id}/keys/toggle-all"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "disableAll": true }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["activeKeysCount"], 0);

    let req = test::TestRequest::delete()
        .uri(&format!("/api/upstreams/{id}/keys/{first_key_id}"))
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["totalKeysCount"], 2);

    // Import: one duplicate skipped, one added.
    let req = test::TestRequest::post()
        .uri(&format!("/api/upstreams/{id}/keys/import"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "keys": ["sk-def", "sk-new"] }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["importedCount"], 1);
    assert_eq!(body["duplicatesSkipped"], 1);
    assert_eq!(body["totalKeysCount"], 3);

    // Toggle a model off.
    let req = test::TestRequest::post()
        .uri(&format!("/api/upstreams/{id}/models/toggle"))
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "modelId": "m1" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["models"][0]["enabled"], false);
    assert_eq!(body["enabledCount"], 0);

    // Follow-upstream providers reject key additions.
    let req = test::TestRequest::post()
        .uri("/api/upstreams")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "provider": "openai", "name": "Follow", "followUpstream": true }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    let follow_id = body["upstream"]["id"].as_str().unwrap().to_string();

    let req = test::TestRequest::post()
        .uri(&format!("/api/upstreams/{follow_id}/keys"))
        .insert_header(("Cookie", cookie))
        .set_json(json!({ "key": "sk-x" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);
}

#[actix_web::test]
async fn fetch_models_validates_upstream_without_network() {
    let (_dir, db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/upstreams/up_missing/fetch-models")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 404);

    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES ('up_nokey', 'openai', 'No Key', NULL, '', NULL, '[]', NULL, 1, 1, 1, 0, 1, 1)",
    )
    .execute(&db.write)
    .await
    .unwrap();

    let req = test::TestRequest::post()
        .uri("/api/upstreams/up_nokey/fetch-models")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);
}

#[actix_web::test]
async fn admin_settings_cache_and_error_cleanup() {
    let (_dir, db, app) = test_app!();
    let cookie = owner_session!(app);

    let req = test::TestRequest::post()
        .uri("/api/admin/settings/optimizations")
        .insert_header(("Cookie", cookie.clone()))
        .set_json(json!({ "cacheEnabled": false, "modelPrefixEnabled": false }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["cacheEnabled"], false);
    assert_eq!(body["modelPrefixEnabled"], false);

    let now = now_ms();
    sqlx::query(
        "INSERT INTO response_cache
         (hash, provider, model, response_json, prompt_tokens, completion_tokens, total_tokens,
          created_at, expires_at)
         VALUES ('h1', 'openai', 'm', '{}', 1, 1, 2, ?, ?)",
    )
    .bind(now)
    .bind(now + 60_000)
    .execute(&db.write)
    .await
    .unwrap();

    let req = test::TestRequest::post()
        .uri("/api/admin/cache/clear")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["cleared"], 1);

    sqlx::query(
        "INSERT INTO telemetry_logs
         (id, provider, endpoint, model, status_code, created_at)
         VALUES ('log_err', 'openai', '/v1/chat/completions', 'm', 500, ?)",
    )
    .bind(now)
    .execute(&db.write)
    .await
    .unwrap();

    let req = test::TestRequest::post()
        .uri("/api/admin/telemetry/clear-errors")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["deleted"], 1);
}
