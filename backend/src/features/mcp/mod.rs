//! MCP server surface, ported from `src/services/mcp/*`.

pub mod routes;
pub mod server;
pub mod tools;
pub mod types;

pub use server::{
    handle_mcp_message, handle_mcp_payload, MCP_PROTOCOL_VERSION, MCP_SERVER_NAME,
    MCP_SERVER_VERSION,
};
pub use tools::{find_mcp_tool, mcp_tools, McpTool, McpToolResult};
