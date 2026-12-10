//! Password hashing/verification.
//!
//! Existing hashes were produced by `Bun.password` with bcrypt (cost 10), so
//! bcrypt is mandatory for login compatibility.

use crate::error::AppError;

pub const BCRYPT_COST: u32 = 10;

pub async fn hash(password: String) -> Result<String, AppError> {
    tokio::task::spawn_blocking(move || bcrypt::hash(password, BCRYPT_COST))
        .await
        .map_err(|error| AppError::internal(error.to_string()))?
        .map_err(|error| AppError::internal(error.to_string()))
}

pub async fn verify(password: String, hash: String) -> bool {
    tokio::task::spawn_blocking(move || bcrypt::verify(password, &hash).unwrap_or(false))
        .await
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[actix_web::test]
    async fn hash_and_verify() {
        let hashed = hash("correct horse battery staple".into()).await.unwrap();
        assert!(hashed.starts_with("$2"));
        assert!(verify("correct horse battery staple".into(), hashed.clone()).await);
        assert!(!verify("wrong".into(), hashed).await);
    }
}
