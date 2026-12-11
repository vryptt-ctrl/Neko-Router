use actix_web::{http::header, test, web, App};
use neko_router::app;
use neko_router::config::Config;
use neko_router::platform::db::Databases;
use neko_router::state::AppState;
use serde_json::{json, Value};

macro_rules! test_app {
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
        let state = web::Data::new(AppState::new(config, databases.clone(), jwt_secret));
        let app = test::init_service(App::new().app_data(state).configure(app::configure)).await;
        (dir, databases, app)
    }};
}

fn session_cookie(response: &actix_web::dev::ServiceResponse) -> String {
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

#[actix_web::test]
async fn setup_then_status_and_owner_listing() {
    let (_dir, _db, app) = test_app!();

    let req = test::TestRequest::get()
        .uri("/api/auth/status")
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["setupRequired"], true);
    assert_eq!(body["authenticated"], false);

    let req = test::TestRequest::post()
        .uri("/api/auth/setup")
        .set_json(json!({ "username": "Owner", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let cookie = session_cookie(&res);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["success"], true);
    assert_eq!(body["user"]["username"], "owner");
    assert_eq!(body["user"]["role"], "owner");
    assert!(body["user"]["isActive"].as_bool().unwrap());

    let req = test::TestRequest::get()
        .uri("/api/auth/status")
        .insert_header(("Cookie", cookie.clone()))
        .to_request();
    let res = test::call_service(&app, req).await;
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["authenticated"], true);

    let req = test::TestRequest::get()
        .uri("/api/users")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["users"].as_array().unwrap().len(), 1);
}

#[actix_web::test]
async fn management_endpoints_are_guarded() {
    let (_dir, _db, app) = test_app!();

    for (uri, expected) in [
        ("/api/users", 403_u16),
        ("/api/invites", 403),
        ("/api/keys", 401),
        ("/api/router-keys", 401),
        ("/api/upstreams", 401),
        ("/api/model-aliases", 401),
    ] {
        let req = test::TestRequest::get().uri(uri).to_request();
        let res = test::call_service(&app, req).await;
        assert_eq!(res.status().as_u16(), expected, "{uri}");
    }
}

#[actix_web::test]
async fn router_key_authorizes_key_endpoints_but_not_owner_endpoints() {
    let (_dir, db, app) = test_app!();

    sqlx::query(
        "INSERT INTO api_keys (id, name, key, description, is_active, created_at, last_used_at)
         VALUES ('ak_test', 'Test', 'nr-api-test', 'desc', 1, 1, NULL)",
    )
    .execute(&db.write)
    .await
    .unwrap();

    let req = test::TestRequest::get()
        .uri("/api/keys")
        .insert_header(("Authorization", "Bearer nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    let req = test::TestRequest::get()
        .uri("/api/router-keys")
        .insert_header(("x-api-key", "nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["keys"].as_array().unwrap().len(), 1);
    assert_eq!(body["keys"][0]["isActive"], true);

    let req = test::TestRequest::get()
        .uri("/api/users")
        .insert_header(("Authorization", "Bearer nr-api-test"))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 403);
}

#[actix_web::test]
async fn invite_registration_and_login() {
    let (_dir, db, app) = test_app!();

    // First owner.
    let req = test::TestRequest::post()
        .uri("/api/auth/setup")
        .set_json(json!({ "username": "owner", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);

    // Create an invite through the domain service.
    let (code, _invite) =
        neko_router::features::auth::service::create_invite(&db.write, "usr_owner", "admin", 48)
            .await
            .unwrap();

    let req = test::TestRequest::post()
        .uri("/api/auth/register")
        .set_json(json!({ "inviteCode": code, "username": "member", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let body: Value = test::read_body_json(res).await;
    assert_eq!(body["user"]["role"], "admin");

    // Invite cannot be reused.
    let req = test::TestRequest::post()
        .uri("/api/auth/register")
        .set_json(json!({ "inviteCode": code, "username": "member2", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 400);

    // Login with the wrong password fails.
    let req = test::TestRequest::post()
        .uri("/api/auth/login")
        .set_json(json!({ "username": "member", "password": "wrong-password" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 401);

    // Login with the right password succeeds.
    let req = test::TestRequest::post()
        .uri("/api/auth/login")
        .set_json(json!({ "username": "member", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
    let cookie = session_cookie(&res);

    // `/me` only accepts the session cookie.
    let req = test::TestRequest::get()
        .uri("/api/auth/me")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 200);
}

#[actix_web::test]
async fn concurrent_setup_creates_only_one_owner() {
    let (_dir, db, _app) = test_app!();

    let first = neko_router::features::auth::service::create_user(
        &db.read,
        &db.write,
        "first",
        "password123",
        "owner",
        true,
    );
    let second = neko_router::features::auth::service::create_user(
        &db.read,
        &db.write,
        "second",
        "password123",
        "owner",
        true,
    );
    let (first, second) = tokio::join!(first, second);

    let created = [first.unwrap(), second.unwrap()]
        .into_iter()
        .filter(|outcome| {
            matches!(
                outcome,
                neko_router::features::auth::service::CreateUserOutcome::Created(_)
            )
        })
        .count();
    assert_eq!(created, 1, "exactly one concurrent setup may win");

    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(&db.read)
        .await
        .unwrap();
    assert_eq!(count, 1);
}

#[actix_web::test]
async fn token_version_invalidates_sessions() {
    let (_dir, db, app) = test_app!();

    let req = test::TestRequest::post()
        .uri("/api/auth/setup")
        .set_json(json!({ "username": "owner", "password": "password123" }))
        .to_request();
    let res = test::call_service(&app, req).await;
    let cookie = session_cookie(&res);

    sqlx::query("UPDATE users SET token_version = token_version + 1")
        .execute(&db.write)
        .await
        .unwrap();

    let req = test::TestRequest::get()
        .uri("/api/auth/me")
        .insert_header(("Cookie", cookie))
        .to_request();
    let res = test::call_service(&app, req).await;
    assert_eq!(res.status().as_u16(), 401);
}
