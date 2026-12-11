//! Web tools (search and readable fetch), ported from
//! `src/services/tools/*`.

pub mod fetch;
pub mod routes;
pub mod search;
pub mod shared;
pub mod types;

pub use fetch::fetch_web_page;
pub use search::search_duck_duck_go;
pub use shared::{collapse_ws, BROWSER_UA};
pub use types::{WebFetchResult, WebSearchResponse, WebSearchResult};
