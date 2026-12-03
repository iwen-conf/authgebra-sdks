//! Three-state optional fields: absent / `null` / value.

use serde::{Deserialize, Deserializer};

/// A required nullable field accepts null, but Serde must still reject a missing key.
pub fn required_option<'de, T, D>(de: D) -> Result<Option<T>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Option::<T>::deserialize(de)
}

/// Missing optional fields use their default; present fields must decode as a non-null T.
pub fn optional_non_nullable<'de, T, D>(de: D) -> Result<Option<T>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    T::deserialize(de).map(Some)
}

/// Deserialize `Option<Option<T>>` so that `null` is `Some(None)` and a missing key (with
/// `#[serde(default)]`) is `None`.
pub fn double_option<'de, T, D>(de: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Option::<T>::deserialize(de).map(Some)
}

/// The ASCII code grammar shared by the server's IAM, resource type and policy validators.
pub fn code_is_valid(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=64).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes.iter().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'_' | b'.' | b'-')
        })
}

/// C2 snapshot commitment: `c2:` plus 64 lowercase hex digits.
pub fn c2_root_is_valid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 67
        && bytes.starts_with(b"c2:")
        && bytes[3..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

/// Reject any checksum that is not a canonical C2 root. The error text never quotes the value.
pub fn deserialize_c2_root<'de, D>(de: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let value = String::deserialize(de)?;
    if c2_root_is_valid(&value) {
        Ok(value)
    } else {
        Err(serde::de::Error::custom("invalid C2 snapshot commitment"))
    }
}

#[cfg(test)]
mod c2_root_tests {
    use super::c2_root_is_valid;

    #[test]
    fn accepts_canonical_c2_root() {
        let lower = format!("c2:{}", "a".repeat(64));
        let mixed_digits = format!("c2:{}", "0123456789abcdef".repeat(4));
        assert!(c2_root_is_valid(&lower));
        assert!(c2_root_is_valid(&mixed_digits));
    }

    #[test]
    fn rejects_empty_bare_hex_v2_and_wrong_case() {
        let hex64 = "a".repeat(64);
        let hex63g = format!("{}g", "a".repeat(63));
        assert!(!c2_root_is_valid(""));
        assert!(!c2_root_is_valid(&hex64));
        assert!(!c2_root_is_valid(&format!("v2:{hex64}")));
        assert!(!c2_root_is_valid(&format!("C2:{hex64}")));
        assert!(!c2_root_is_valid(&format!("c2:{}", "A".repeat(64))));
        assert!(!c2_root_is_valid(&format!("c2:{}", "a".repeat(63))));
        assert!(!c2_root_is_valid(&format!("c2:{}", "a".repeat(65))));
        assert!(!c2_root_is_valid(&format!("c2:{hex63g}")));
    }
}
