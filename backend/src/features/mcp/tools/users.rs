//! Owner-only user and invite tools.

use serde_json::{json, Map, Value};

use super::schema::{as_bool, as_i64, as_string, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::features::auth::service as auth_service;
use crate::platform::db::models::PublicUser;
use crate::platform::db::repo::users;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UserTool {
    ListUsers,
    ListInvites,
    CreateInvite,
    RevokeInvite,
    UpdateUser,
    ResetUserPassword,
    DeleteUser,
}

impl UserTool {
    pub fn all() -> Vec<Self> {
        vec![
            Self::ListUsers,
            Self::ListInvites,
            Self::CreateInvite,
            Self::RevokeInvite,
            Self::UpdateUser,
            Self::ResetUserPassword,
            Self::DeleteUser,
        ]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::ListUsers => "list_users",
            Self::ListInvites => "list_invites",
            Self::CreateInvite => "create_invite",
            Self::RevokeInvite => "revoke_invite",
            Self::UpdateUser => "update_user",
            Self::ResetUserPassword => "reset_user_password",
            Self::DeleteUser => "delete_user",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::ListUsers => "List dashboard users (owner only).",
            Self::ListInvites => "List invite codes with status and creator (owner only).",
            Self::CreateInvite => {
                "Create a one-time invite code; the code is returned once (owner only)."
            }
            Self::RevokeInvite => "Revoke an invite code by id (owner only).",
            Self::UpdateUser => "Update a dashboard user's role or active status (owner only).",
            Self::ResetUserPassword => "Reset a dashboard user's password (owner only).",
            Self::DeleteUser => "Delete a dashboard user (owner only).",
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::ListUsers | Self::ListInvites => object_schema(json!({}), &[]),
            Self::CreateInvite => object_schema(
                json!({
                    "role": {
                        "type": "string",
                        "enum": ["owner", "admin"],
                        "description": "Role granted by the invite (default admin).",
                    },
                    "expiresInHours": {
                        "type": "integer",
                        "minimum": 1,
                        "description": "Lifetime in hours (default 48, capped at 720).",
                    },
                }),
                &[],
            ),
            Self::RevokeInvite | Self::DeleteUser => object_schema(
                json!({ "id": { "type": "string", "minLength": 1 } }),
                &["id"],
            ),
            Self::UpdateUser => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1 },
                    "role": { "type": "string", "enum": ["owner", "admin"] },
                    "isActive": { "type": "boolean" },
                }),
                &["id"],
            ),
            Self::ResetUserPassword => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1 },
                    "newPassword": { "type": "string", "minLength": 1 },
                }),
                &["id", "newPassword"],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        json!({
            "readOnlyHint": matches!(self, Self::ListUsers | Self::ListInvites),
            "destructiveHint": matches!(self, Self::RevokeInvite | Self::DeleteUser),
            "idempotentHint": matches!(
                self,
                Self::ListUsers | Self::ListInvites | Self::RevokeInvite | Self::UpdateUser
            ),
            "openWorldHint": false,
        })
    }

    pub async fn call(
        &self,
        state: &AppState,
        auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        if !auth.is_owner {
            return McpToolResult::error("Owner access required");
        }
        match self {
            Self::ListUsers => match users::list_users(&state.db.read).await {
                Ok(rows) => {
                    let users: Vec<PublicUser> = rows.iter().map(PublicUser::from).collect();
                    McpToolResult::ok(pretty(&serde_json::to_value(users).unwrap_or(Value::Null)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::ListInvites => match auth_service::list_invite_views(&state.db.read).await {
                Ok(views) => {
                    McpToolResult::ok(pretty(&serde_json::to_value(views).unwrap_or(Value::Null)))
                }
                Err(error) => McpToolResult::error(error.message),
            },
            Self::CreateInvite => {
                let role = as_string(args, "role");
                let hours = as_i64(args, "expiresInHours");
                let creator = match auth.user_id.clone() {
                    Some(id) => id,
                    None => match auth_service::primary_owner_id(&state.db.read).await {
                        Ok(Some(id)) => id,
                        Ok(None) => {
                            return McpToolResult::error(
                                "No active owner available to attribute the invite",
                            )
                        }
                        Err(error) => return McpToolResult::error(error.message),
                    },
                };
                match auth_service::create_invite_with_view(
                    &state.db.read,
                    &state.db.write,
                    &creator,
                    role,
                    hours,
                )
                .await
                {
                    Ok(auth_service::CreateInviteOutcome::Created(created)) => {
                        let created = *created;
                        McpToolResult::ok(pretty(&json!({
                            "code": created.code,
                            "invite": created.invite,
                            "warning": "The invite code is shown only once and cannot be retrieved later.",
                        })))
                    }
                    Ok(auth_service::CreateInviteOutcome::InvalidRole) => {
                        McpToolResult::error("Invalid role")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::RevokeInvite => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match users::revoke_invite(&state.db.write, id).await {
                    Ok(()) => McpToolResult::ok(format!("Invite {id} revoked")),
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::UpdateUser => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match auth_service::update_user(
                    &state.db.read,
                    &state.db.write,
                    auth.user_id.as_deref(),
                    id,
                    as_string(args, "role"),
                    as_bool(args, "isActive"),
                )
                .await
                {
                    Ok(auth_service::UpdateUserOutcome::Updated(user)) => {
                        McpToolResult::ok(pretty(&json!({ "success": true, "user": user })))
                    }
                    Ok(auth_service::UpdateUserOutcome::NotFound) => {
                        McpToolResult::error("User not found")
                    }
                    Ok(auth_service::UpdateUserOutcome::SelfTarget) => {
                        McpToolResult::error("You cannot change your own role or active status")
                    }
                    Ok(auth_service::UpdateUserOutcome::InvalidRole) => {
                        McpToolResult::error("Invalid role")
                    }
                    Ok(auth_service::UpdateUserOutcome::LastOwner) => McpToolResult::error(
                        "The last active owner cannot be demoted or deactivated",
                    ),
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::ResetUserPassword => {
                let (Some(id), Some(new_password)) =
                    (as_string(args, "id"), as_string(args, "newPassword"))
                else {
                    return McpToolResult::error("id and newPassword are required");
                };
                match auth_service::reset_user_password(
                    &state.db.read,
                    &state.db.write,
                    id,
                    new_password,
                )
                .await
                {
                    Ok(auth_service::ResetPasswordOutcome::Reset) => {
                        McpToolResult::ok("Password reset successfully")
                    }
                    Ok(auth_service::ResetPasswordOutcome::NotFound) => {
                        McpToolResult::error("User not found")
                    }
                    Ok(auth_service::ResetPasswordOutcome::Invalid(message)) => {
                        McpToolResult::error(message)
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::DeleteUser => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match auth_service::delete_user(
                    &state.db.read,
                    &state.db.write,
                    auth.user_id.as_deref(),
                    id,
                )
                .await
                {
                    Ok(auth_service::DeleteUserOutcome::Deleted) => {
                        McpToolResult::ok(format!("User {id} deleted"))
                    }
                    Ok(auth_service::DeleteUserOutcome::NotFound) => {
                        McpToolResult::error("User not found")
                    }
                    Ok(auth_service::DeleteUserOutcome::SelfDelete) => {
                        McpToolResult::error("You cannot delete your own account")
                    }
                    Ok(auth_service::DeleteUserOutcome::LastOwner) => {
                        McpToolResult::error("The last active owner cannot be deleted")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;
    use crate::platform::db::models::User;
    use crate::platform::db::Databases;
    use tempfile::tempdir;

    async fn test_state() -> (AppState, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        config.jwt_secret = String::new();
        let databases = Databases::initialize(&config).await.unwrap();
        (
            AppState::new(config, databases, "test-secret".to_string()),
            dir,
        )
    }

    fn owner() -> ToolAuth {
        ToolAuth {
            is_admin: true,
            is_owner: true,
            ..ToolAuth::default()
        }
    }

    fn non_owner() -> ToolAuth {
        ToolAuth {
            is_admin: true,
            ..ToolAuth::default()
        }
    }

    fn owner_as(id: &str) -> ToolAuth {
        ToolAuth {
            is_admin: true,
            is_owner: true,
            user_id: Some(id.to_string()),
            ..ToolAuth::default()
        }
    }

    async fn seed_user(
        state: &AppState,
        id: &str,
        username: &str,
        role: &str,
        is_active: i64,
        created_at: i64,
    ) {
        let user = User {
            id: id.to_string(),
            username: username.to_string(),
            password_hash: "seed-hash".to_string(),
            role: role.to_string(),
            is_active,
            token_version: 0,
            created_at,
            last_login_at: None,
        };
        users::insert_user(&state.db.write, &user).await.unwrap();
    }

    async fn call(state: &AppState, auth: &ToolAuth, tool: UserTool, args: Value) -> McpToolResult {
        tool.call(state, auth, args.as_object().unwrap()).await
    }

    #[tokio::test]
    async fn owner_lists_users_and_invites() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;

        let result = call(&state, &owner(), UserTool::ListUsers, json!({})).await;
        assert!(!result.is_error, "{}", result.text);
        let users: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(users.as_array().unwrap().len(), 1);
        assert_eq!(users[0]["username"], "owner");
        assert!(users[0].get("passwordHash").is_none());

        let result = call(&state, &owner(), UserTool::ListInvites, json!({})).await;
        assert!(!result.is_error, "{}", result.text);
        let invites: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(invites, json!([]));
    }

    #[tokio::test]
    async fn create_and_revoke_invite() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;

        let result = call(&state, &owner(), UserTool::CreateInvite, json!({})).await;
        assert!(!result.is_error, "{}", result.text);
        let created: Value = serde_json::from_str(&result.text).unwrap();
        assert!(created["code"].as_str().unwrap().len() > 20);
        assert_eq!(created["invite"]["role"], "admin");
        assert_eq!(created["invite"]["status"], "active");
        assert_eq!(created["invite"]["createdByName"], "owner");
        assert!(created["warning"].is_string());
        let invite_id = created["invite"]["id"].as_str().unwrap().to_string();

        let result = call(&state, &owner(), UserTool::ListInvites, json!({})).await;
        let invites: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(invites.as_array().unwrap().len(), 1);

        let result = call(
            &state,
            &owner(),
            UserTool::RevokeInvite,
            json!({ "id": invite_id }),
        )
        .await;
        assert!(!result.is_error, "{}", result.text);

        let result = call(&state, &owner(), UserTool::ListInvites, json!({})).await;
        let invites: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(invites, json!([]));
    }

    #[tokio::test]
    async fn create_invite_rejects_invalid_role() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;

        let result = call(
            &state,
            &owner(),
            UserTool::CreateInvite,
            json!({ "role": "member" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "Invalid role");
    }

    #[tokio::test]
    async fn update_user_role_and_active_status() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;
        seed_user(&state, "usr_admin", "admin", "admin", 1, 2).await;

        let result = call(
            &state,
            &owner(),
            UserTool::UpdateUser,
            json!({ "id": "usr_admin", "role": "owner" }),
        )
        .await;
        assert!(!result.is_error, "{}", result.text);
        let body: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(body["user"]["role"], "owner");

        let result = call(
            &state,
            &owner(),
            UserTool::UpdateUser,
            json!({ "id": "usr_admin", "isActive": false }),
        )
        .await;
        assert!(!result.is_error, "{}", result.text);
        let body: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(body["user"]["isActive"], json!(false));

        // Only one active owner remains, so it cannot be demoted.
        let result = call(
            &state,
            &owner(),
            UserTool::UpdateUser,
            json!({ "id": "usr_owner", "role": "admin" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(
            result.text,
            "The last active owner cannot be demoted or deactivated"
        );

        let result = call(
            &state,
            &owner(),
            UserTool::UpdateUser,
            json!({ "id": "usr_admin", "role": "member" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "Invalid role");
    }

    #[tokio::test]
    async fn reset_user_password() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;
        seed_user(&state, "usr_member", "member", "admin", 1, 2).await;

        let result = call(
            &state,
            &owner(),
            UserTool::ResetUserPassword,
            json!({ "id": "usr_member", "newPassword": "newpassword123" }),
        )
        .await;
        assert!(!result.is_error, "{}", result.text);

        let user = users::find_by_id(&state.db.read, "usr_member")
            .await
            .unwrap()
            .unwrap();
        assert!(auth_service::verify_user_password(&user, "newpassword123").await);

        let result = call(
            &state,
            &owner(),
            UserTool::ResetUserPassword,
            json!({ "id": "usr_member", "newPassword": "short" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "Password must be at least 8 characters");

        let result = call(
            &state,
            &owner(),
            UserTool::ResetUserPassword,
            json!({ "id": "usr_missing", "newPassword": "newpassword123" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "User not found");
    }

    #[tokio::test]
    async fn delete_user_with_guards() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;
        seed_user(&state, "usr_member", "member", "admin", 1, 2).await;

        let result = call(
            &state,
            &owner(),
            UserTool::DeleteUser,
            json!({ "id": "usr_member" }),
        )
        .await;
        assert!(!result.is_error, "{}", result.text);
        assert!(users::find_by_id(&state.db.read, "usr_member")
            .await
            .unwrap()
            .is_none());

        let result = call(
            &state,
            &owner(),
            UserTool::DeleteUser,
            json!({ "id": "usr_owner" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "The last active owner cannot be deleted");

        let result = call(
            &state,
            &owner(),
            UserTool::DeleteUser,
            json!({ "id": "usr_missing" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "User not found");
    }

    #[tokio::test]
    async fn self_targeting_is_rejected_when_caller_id_is_known() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;
        seed_user(&state, "usr_owner2", "owner2", "owner", 1, 2).await;
        let caller = owner_as("usr_owner");

        let result = call(
            &state,
            &caller,
            UserTool::UpdateUser,
            json!({ "id": "usr_owner", "role": "admin" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(
            result.text,
            "You cannot change your own role or active status"
        );

        let result = call(
            &state,
            &caller,
            UserTool::DeleteUser,
            json!({ "id": "usr_owner" }),
        )
        .await;
        assert!(result.is_error);
        assert_eq!(result.text, "You cannot delete your own account");
    }

    #[tokio::test]
    async fn invite_is_attributed_to_the_caller() {
        let (state, _dir) = test_state().await;
        seed_user(&state, "usr_owner", "owner", "owner", 1, 1).await;
        seed_user(&state, "usr_admin", "admin", "admin", 1, 2).await;

        let result = call(
            &state,
            &owner_as("usr_admin"),
            UserTool::CreateInvite,
            json!({}),
        )
        .await;
        assert!(!result.is_error, "{}", result.text);
        let created: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(created["invite"]["createdByName"], "admin");
    }

    #[tokio::test]
    async fn non_owner_is_rejected_for_every_tool() {
        let (state, _dir) = test_state().await;
        for tool in UserTool::all() {
            let result = call(&state, &non_owner(), tool, json!({})).await;
            assert!(result.is_error, "{}", tool.name());
            assert_eq!(result.text, "Owner access required", "{}", tool.name());
        }
    }
}
