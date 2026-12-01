//! Values longer than one native credential holds, kept as numbered parts.
//!
//! Windows Credential Manager keeps at most 2560 bytes of UTF-16 per credential, about 1280
//! characters, and a ChatGPT sign-in is longer. A value that fits is stored whole, as before;
//! a longer one is stored as parts at `<account>#1`, `<account>#2`, ..., and the account itself
//! holds a header naming how many there are. Account segments never contain `#`, so a part
//! never collides with another account (`account_for`).

use super::{BackendError, CredentialBackend};

/// UTF-16 code units Windows Credential Manager keeps per credential (`CRED_MAX_CREDENTIAL_BLOB_SIZE`
/// is 2560 bytes).
pub const WINDOWS_MAX_UNITS: usize = 1280;

/// Starts a header. Credentials never contain NUL, so no stored value reads as one.
const HEADER: &str = "\0open-pencil-parts:";

pub struct PartedBackend<B> {
    inner: B,
    max_units: usize,
}

impl<B: CredentialBackend> PartedBackend<B> {
    pub const fn new(inner: B, max_units: usize) -> Self {
        Self { inner, max_units }
    }

    fn part_account(account: &str, index: usize) -> String {
        format!("{account}#{index}")
    }

    /// How many parts the account's stored value says it has, or none when it is stored whole.
    fn stored_parts(&self, account: &str) -> Result<Option<usize>, BackendError> {
        Ok(self
            .inner
            .read(account)?
            .and_then(|value| parse_header(&value)))
    }

    fn remove_parts(&self, account: &str, from: usize, to: usize) -> Result<(), BackendError> {
        for index in from..=to {
            self.inner.remove(&Self::part_account(account, index))?;
        }
        Ok(())
    }
}

fn parse_header(value: &str) -> Option<usize> {
    value
        .strip_prefix(HEADER)
        .and_then(|count| count.parse().ok())
}

/// `value` cut into pieces of at most `max_units` UTF-16 code units, never inside a character.
fn split_units(value: &str, max_units: usize) -> Vec<&str> {
    let mut parts = Vec::new();
    let (mut start, mut units) = (0, 0);
    for (offset, character) in value.char_indices() {
        if units + character.len_utf16() > max_units {
            parts.push(&value[start..offset]);
            (start, units) = (offset, 0);
        }
        units += character.len_utf16();
    }
    parts.push(&value[start..]);
    parts
}

impl<B: CredentialBackend> CredentialBackend for PartedBackend<B> {
    fn exists(&self, account: &str) -> Result<bool, BackendError> {
        self.inner.exists(account)
    }

    fn read(&self, account: &str) -> Result<Option<String>, BackendError> {
        let Some(stored) = self.inner.read(account)? else {
            return Ok(None);
        };
        let Some(count) = parse_header(&stored) else {
            return Ok(Some(stored));
        };
        let mut value = String::new();
        for index in 1..=count {
            // A missing part means the value can't be read whole; a partial one is never returned.
            let part = self
                .inner
                .read(&Self::part_account(account, index))?
                .ok_or(BackendError::Failed)?;
            value.push_str(&part);
        }
        Ok(Some(value))
    }

    fn write(&self, account: &str, value: &str) -> Result<(), BackendError> {
        let previous = self.stored_parts(account)?.unwrap_or(0);
        if value.encode_utf16().count() <= self.max_units {
            self.inner.write(account, value)?;
            return self.remove_parts(account, 1, previous);
        }
        let parts = split_units(value, self.max_units);
        // Parts first, so the header never names a part that isn't there yet.
        for (index, part) in parts.iter().enumerate() {
            self.inner
                .write(&Self::part_account(account, index + 1), part)?;
        }
        self.inner
            .write(account, &format!("{HEADER}{}", parts.len()))?;
        self.remove_parts(account, parts.len() + 1, previous)
    }

    fn remove(&self, account: &str) -> Result<(), BackendError> {
        let parts = self.stored_parts(account)?.unwrap_or(0);
        // The header goes first: once it is gone the value reads as missing, and a part left
        // behind by a later failure is never read.
        self.inner.remove(account)?;
        self.remove_parts(account, 1, parts)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{collections::HashMap, sync::Mutex};

    /// A store that refuses values longer than Windows Credential Manager keeps.
    #[derive(Default)]
    struct LimitedBackend(Mutex<HashMap<String, String>>);

    impl LimitedBackend {
        fn accounts(&self) -> Vec<String> {
            let mut accounts: Vec<_> = self.0.lock().unwrap().keys().cloned().collect();
            accounts.sort();
            accounts
        }
    }

    impl CredentialBackend for LimitedBackend {
        fn read(&self, account: &str) -> Result<Option<String>, BackendError> {
            Ok(self.0.lock().unwrap().get(account).cloned())
        }

        fn write(&self, account: &str, value: &str) -> Result<(), BackendError> {
            if value.encode_utf16().count() > WINDOWS_MAX_UNITS {
                return Err(BackendError::TooLong);
            }
            self.0
                .lock()
                .unwrap()
                .insert(account.to_owned(), value.to_owned());
            Ok(())
        }

        fn remove(&self, account: &str) -> Result<(), BackendError> {
            self.0.lock().unwrap().remove(account);
            Ok(())
        }
    }

    const ACCOUNT: &str = "v1:chatgpt:default:api-key";

    fn backend() -> PartedBackend<LimitedBackend> {
        PartedBackend::new(LimitedBackend::default(), WINDOWS_MAX_UNITS)
    }

    /// About the size of a ChatGPT sign-in: a 1.7k access token, a refresh token, and the rest.
    fn sign_in() -> String {
        format!(
            r#"{{"access":"{}","refresh":"{}","expires":1764000000000,"accountId":"acc","email":"ä@example.com"}}"#,
            "a".repeat(1750),
            "r".repeat(211)
        )
    }

    #[test]
    fn the_unparted_store_refuses_a_sign_in() {
        assert_eq!(
            LimitedBackend::default().write(ACCOUNT, &sign_in()),
            Err(BackendError::TooLong)
        );
    }

    #[test]
    fn stores_a_short_value_whole() {
        let backend = backend();
        backend.write(ACCOUNT, "sk-short").unwrap();
        assert_eq!(backend.inner.accounts(), vec![ACCOUNT.to_owned()]);
        assert_eq!(backend.read(ACCOUNT).unwrap().as_deref(), Some("sk-short"));
    }

    #[test]
    fn reads_back_a_long_value_stored_in_parts() {
        let backend = backend();
        let value = sign_in();
        backend.write(ACCOUNT, &value).unwrap();
        assert_eq!(
            backend.inner.accounts(),
            vec![
                ACCOUNT.to_owned(),
                format!("{ACCOUNT}#1"),
                format!("{ACCOUNT}#2")
            ]
        );
        assert_eq!(backend.read(ACCOUNT).unwrap(), Some(value));
        assert!(backend.exists(ACCOUNT).unwrap());
    }

    #[test]
    fn never_splits_a_character_across_parts() {
        let backend = PartedBackend::new(LimitedBackend::default(), 3);
        // Each emoji is two UTF-16 code units, so a part holds one and a part boundary falls
        // where the next would overflow.
        let value = "a😀😀b";
        assert_eq!(split_units(value, 3), vec!["a😀", "😀b"]);
        assert_eq!(split_units("abc", 3), vec!["abc"]);
        backend.write(ACCOUNT, value).unwrap();
        assert_eq!(backend.read(ACCOUNT).unwrap().as_deref(), Some(value));
    }

    #[test]
    fn rewriting_removes_parts_the_new_value_does_not_use() {
        let backend = backend();
        backend.write(ACCOUNT, &"x".repeat(3000)).unwrap();
        assert_eq!(backend.inner.accounts().len(), 4);
        backend.write(ACCOUNT, &sign_in()).unwrap();
        assert_eq!(backend.inner.accounts().len(), 3);
        assert_eq!(backend.read(ACCOUNT).unwrap(), Some(sign_in()));
        backend.write(ACCOUNT, "sk-short").unwrap();
        assert_eq!(backend.inner.accounts(), vec![ACCOUNT.to_owned()]);
        assert_eq!(backend.read(ACCOUNT).unwrap().as_deref(), Some("sk-short"));
    }

    #[test]
    fn removing_removes_every_part() {
        let backend = backend();
        backend.write(ACCOUNT, &sign_in()).unwrap();
        backend.remove(ACCOUNT).unwrap();
        assert!(backend.inner.accounts().is_empty());
        assert_eq!(backend.read(ACCOUNT).unwrap(), None);
    }

    #[test]
    fn a_missing_part_fails_instead_of_returning_part_of_the_value() {
        let backend = backend();
        backend.write(ACCOUNT, &sign_in()).unwrap();
        backend.inner.remove(&format!("{ACCOUNT}#2")).unwrap();
        assert_eq!(backend.read(ACCOUNT), Err(BackendError::Failed));
    }
}
