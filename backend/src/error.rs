//! Error type for the HTTP layer.
//!
//! The proxy endpoints speak two different envelopes (OpenAI and Anthropic),
//! so the error carries the provider shape it must be rendered in.

use actix_web::http::StatusCode;
use actix_web::{HttpResponse, ResponseError};
use serde_json::json;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorEnvelope {
    /// `{ "error": { "message", "type", "param"?, "code"? } }`
    OpenAi,
    /// `{ "type": "error", "error": { "type", "message" } }`
    Anthropic,
    /// Plain management API error used by `/api/*`: `{ "error": "..." }`.
    Simple,
}

#[derive(Debug, thiserror::Error)]
#[error("{message}")]
pub struct AppError {
    pub status: StatusCode,
    pub message: String,
    pub error_type: String,
    pub code: Option<String>,
    /// `Some(Value::Null)` renders an explicit `"param": null`, which some
    /// OpenAI-compatible endpoints send.
    pub param: Option<serde_json::Value>,
    pub envelope: ErrorEnvelope,
}

impl AppError {
    pub fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
            error_type: "invalid_request_error".to_string(),
            code: None,
            param: None,
            envelope: ErrorEnvelope::Simple,
        }
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, message)
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, message)
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, message)
    }

    pub fn openai(mut self) -> Self {
        self.envelope = ErrorEnvelope::OpenAi;
        self
    }

    pub fn anthropic(mut self) -> Self {
        self.envelope = ErrorEnvelope::Anthropic;
        self
    }

    pub fn simple(mut self) -> Self {
        self.envelope = ErrorEnvelope::Simple;
        self
    }

    pub fn with_type(mut self, error_type: impl Into<String>) -> Self {
        self.error_type = error_type.into();
        self
    }

    pub fn with_code(mut self, code: impl Into<String>) -> Self {
        self.code = Some(code.into());
        self
    }

    pub fn with_param(mut self, param: impl Into<serde_json::Value>) -> Self {
        self.param = Some(param.into());
        self
    }

    pub fn envelope(mut self, envelope: ErrorEnvelope) -> Self {
        self.envelope = envelope;
        self
    }

    fn body(&self) -> serde_json::Value {
        match self.envelope {
            ErrorEnvelope::OpenAi => {
                let mut error = json!({
                    "message": self.message,
                    "type": self.error_type,
                });
                if let Some(param) = &self.param {
                    error["param"] = param.clone();
                }
                if let Some(code) = &self.code {
                    error["code"] = json!(code);
                }
                json!({ "error": error })
            }
            ErrorEnvelope::Anthropic => json!({
                "type": "error",
                "error": {
                    "type": self.error_type,
                    "message": self.message,
                }
            }),
            ErrorEnvelope::Simple => json!({ "error": self.message }),
        }
    }
}

impl ResponseError for AppError {
    fn status_code(&self) -> StatusCode {
        self.status
    }

    fn error_response(&self) -> HttpResponse {
        HttpResponse::build(self.status).json(self.body())
    }
}

impl From<sqlx::Error> for AppError {
    fn from(error: sqlx::Error) -> Self {
        tracing::error!(?error, "database error");
        Self::internal("Internal database error")
    }
}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        tracing::error!(?error, "io error");
        Self::internal("Internal I/O error")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openai_envelope_omits_absent_param_and_code() {
        let error = AppError::bad_request("bad").openai();
        let body = error.body();
        assert_eq!(body["error"]["message"], "bad");
        assert!(body["error"].get("param").is_none());
        assert!(body["error"].get("code").is_none());
    }

    #[test]
    fn openai_envelope_keeps_explicit_param() {
        let error = AppError::bad_request("bad").openai().with_param("model");
        assert_eq!(error.body()["error"]["param"], "model");
    }

    #[test]
    fn anthropic_envelope_shape() {
        let error = AppError::unauthorized("denied").anthropic();
        let body = error.body();
        assert_eq!(body["type"], "error");
        assert_eq!(body["error"]["message"], "denied");
    }
}
