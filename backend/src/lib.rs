//! Neko-Router backend, Rust rewrite.
//!
//! The crate is split into a library and a thin binary so integration tests
//! can build the same `App` the server runs without spawning a process.

pub mod app;
pub mod auth;
pub mod config;
pub mod db;
pub mod docs;
pub mod env_watch;
pub mod error;
pub mod middleware;
pub mod routes;
pub mod services;
pub mod shared;
pub mod sse;
pub mod state;
pub mod util;
pub mod web;
