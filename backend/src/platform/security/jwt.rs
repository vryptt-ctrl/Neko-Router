//! Session tokens: HS256 JWT with the same claims as the Bun backend
//! (`sub`, `role`, `tv`, `exp`) so existing dashboard sessions stay valid.

use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};

use crate::platform::db::models::User;

pub const SESSION_TTL_SECONDS: i64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub role: String,
    pub tv: i64,
    pub exp: usize,
}

pub fn sign(secret: &str, user: &User) -> Result<String, jsonwebtoken::errors::Error> {
    let exp = (crate::platform::util::now_ms() / 1000 + SESSION_TTL_SECONDS) as usize;
    let claims = Claims {
        sub: user.id.clone(),
        role: user.role.clone(),
        tv: user.token_version,
        exp,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
}

pub fn verify(secret: &str, token: &str) -> Option<Claims> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.validate_exp = true;
    decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )
    .ok()
    .map(|data| data.claims)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user() -> User {
        User {
            id: "usr_1".into(),
            username: "owner".into(),
            password_hash: String::new(),
            role: "owner".into(),
            is_active: 1,
            token_version: 3,
            created_at: 0,
            last_login_at: None,
        }
    }

    #[test]
    fn roundtrip() {
        let token = sign("a-secret-that-is-long-enough-for-tests", &user()).unwrap();
        let claims = verify("a-secret-that-is-long-enough-for-tests", &token).unwrap();
        assert_eq!(claims.sub, "usr_1");
        assert_eq!(claims.tv, 3);
        assert_eq!(claims.role, "owner");
    }

    #[test]
    fn rejects_wrong_secret() {
        let token = sign("secret-one-that-is-long-enough", &user()).unwrap();
        assert!(verify("secret-two-that-is-long-enough", &token).is_none());
    }
}
