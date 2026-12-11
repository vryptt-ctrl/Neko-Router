//! Neko-Router backend, Rust rewrite.
//!
//! The crate is split into a library and a thin binary so integration tests
//! can build the same `App` the server runs without spawning a process.
//!
//! Layout: `features/` holds vertical slices (route + service + repo per
//! domain), `platform/` holds cross-cutting infrastructure (database,
//! security, HTTP plumbing, pricing).

pub mod app;
pub mod config;
pub mod error;
pub mod features;
pub mod platform;
pub mod state;
