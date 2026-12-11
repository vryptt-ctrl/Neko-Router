//! MCP tool registry.
//!
//! Each domain owns an enum of tools in its own module; `McpTool` is a thin
//! composite that dispatches by domain. Adding a tool only touches the domain
//! module (variant, schema, handler and its `all()` list).

pub mod admin;
pub mod aliases;
pub mod catalog;
pub mod keys;
pub mod schema;
pub mod telemetry;
pub mod upstreams;
pub mod users;
pub mod web;

use serde_json::{json, Map, Value};

use crate::platform::db::models::ClientKey;
use crate::state::AppState;

/// Caller identity available to a tool, derived from the request's
/// `AuthContext`. Read-only tools mostly ignore it; owner-only tools and the
/// model catalog use it.
#[derive(Debug, Clone, Default)]
pub struct ToolAuth {
    /// Dashboard session or admin JWT.
    pub is_admin: bool,
    pub is_owner: bool,
    /// Authenticated through a Router Integration API key.
    pub via_router_key: bool,
    /// Dashboard user id behind the request, when a session/JWT was used.
    /// Lets owner-only tools enforce self-targeting guards.
    pub user_id: Option<String>,
    /// Client key behind the request, when the caller used one.
    pub client_key: Option<ClientKey>,
}

impl ToolAuth {
    pub fn can_admin(&self) -> bool {
        self.is_admin || self.via_router_key
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpToolResult {
    pub text: String,
    pub is_error: bool,
}

impl McpToolResult {
    pub fn ok(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            is_error: false,
        }
    }

    pub fn error(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            is_error: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum McpTool {
    Web(web::WebTool),
    Catalog(catalog::CatalogTool),
    Telemetry(telemetry::TelemetryTool),
    Keys(keys::KeysTool),
    Upstreams(upstreams::UpstreamsTool),
    Aliases(aliases::AliasTool),
    Admin(admin::AdminTool),
    Users(users::UserTool),
}

macro_rules! delegate {
    ($($variant:ident => $ty:ident),+ $(,)?) => {
        impl McpTool {
            pub fn name(&self) -> &'static str {
                match self {
                    $(Self::$variant(tool) => tool.name()),+
                }
            }

            pub fn description(&self) -> &'static str {
                match self {
                    $(Self::$variant(tool) => tool.description()),+
                }
            }

            pub fn input_schema(&self) -> Value {
                match self {
                    $(Self::$variant(tool) => tool.input_schema()),+
                }
            }

            pub fn annotations(&self) -> Value {
                match self {
                    $(Self::$variant(tool) => tool.annotations()),+
                }
            }

            pub async fn call(
                &self,
                state: &AppState,
                auth: &ToolAuth,
                args: &Map<String, Value>,
            ) -> McpToolResult {
                match self {
                    $(Self::$variant(tool) => tool.call(state, auth, args).await),+
                }
            }
        }
    };
}

delegate! {
    Web => WebTool,
    Catalog => CatalogTool,
    Telemetry => TelemetryTool,
    Keys => KeysTool,
    Upstreams => UpstreamsTool,
    Aliases => AliasTool,
    Admin => AdminTool,
    Users => UserTool,
}

impl McpTool {
    pub fn descriptor(&self) -> Value {
        json!({
            "name": self.name(),
            "description": self.description(),
            "inputSchema": self.input_schema(),
            "annotations": self.annotations(),
        })
    }
}

pub fn mcp_tools() -> Vec<McpTool> {
    let mut tools = Vec::new();
    tools.extend(web::WebTool::all().into_iter().map(McpTool::Web));
    tools.extend(
        catalog::CatalogTool::all()
            .into_iter()
            .map(McpTool::Catalog),
    );
    tools.extend(
        telemetry::TelemetryTool::all()
            .into_iter()
            .map(McpTool::Telemetry),
    );
    tools.extend(keys::KeysTool::all().into_iter().map(McpTool::Keys));
    tools.extend(
        upstreams::UpstreamsTool::all()
            .into_iter()
            .map(McpTool::Upstreams),
    );
    tools.extend(aliases::AliasTool::all().into_iter().map(McpTool::Aliases));
    tools.extend(admin::AdminTool::all().into_iter().map(McpTool::Admin));
    tools.extend(users::UserTool::all().into_iter().map(McpTool::Users));
    tools
}

pub fn find_mcp_tool(name: &str) -> Option<McpTool> {
    mcp_tools().into_iter().find(|tool| tool.name() == name)
}

#[cfg(test)]
mod tests {
    use super::schema::validate_args;
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn registry_names_are_unique_and_findable() {
        let tools = mcp_tools();
        let mut names = HashSet::new();
        for tool in &tools {
            assert!(names.insert(tool.name()), "duplicate tool {}", tool.name());
            assert!(find_mcp_tool(tool.name()).is_some());
        }
        for expected in ["search_web", "fetch_url", "list_models", "telemetry_stats"] {
            assert!(names.contains(expected), "missing {expected}");
        }
        assert!(find_mcp_tool("nope").is_none());
    }

    #[test]
    fn every_schema_is_a_valid_object_and_descriptor_has_annotations() {
        for tool in mcp_tools() {
            let schema = tool.input_schema();
            assert_eq!(schema["type"], "object", "{}", tool.name());
            assert_eq!(schema["additionalProperties"], false, "{}", tool.name());
            assert!(schema["properties"].is_object(), "{}", tool.name());
            let has_required = schema["required"]
                .as_array()
                .map(|required| !required.is_empty())
                .unwrap_or(false);
            assert_eq!(
                validate_args(&schema, &Map::new()).is_ok(),
                !has_required,
                "{}",
                tool.name()
            );
            let descriptor = tool.descriptor();
            assert_eq!(descriptor["name"], tool.name());
            assert!(descriptor["annotations"]["readOnlyHint"].is_boolean());
        }
    }
}
