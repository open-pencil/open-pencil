//! Values longer than one native credential holds, kept as numbered parts.
//!
//! Windows Credential Manager keeps at most 2560 bytes of UTF-16 per credential, about 1280
//! characters, and a ChatGPT sign-in is longer. A value that fits is stored whole, as before;
//! a longer one is stored as parts at `<account>#<generation>.1`, `.2`, ..., and the account
//! itself holds a header naming the generation and how many parts it has. Each write uses a new
//! generation and switches to it with the one header write, so an interrupted write leaves the
//! old value or the new one, never a mix. Account segments never contain `#`, so a part never
//! collides with another account (`account_for`).

use super::{BackendError, CredentialBackend};

/// UTF-16 code units Windows Credential Manager keeps per credential (`CRED_MAX_CREDENTIAL_BLOB_SIZE`
/// is 2560 bytes).
pub const WINDOWS_MAX_UNITS: usize = 1280;

/// Starts a header. Credentials never contain NUL, so no stored value reads as one.
const HEADER: &str = "\0open-pencil-parts:";

/// Which parts hold a value: their generation and how many there are.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Parts {
    generation: u32,
    count: usize,
}

impl Parts {
    fn parse(value: &str) -> Option<Self> {
        let (generation, count) = value.strip_prefix(HEADER)?.split_once(':')?;
        Some(Self {
            generation: generation.parse().ok()?,
            count: count.parse().ok()?,
        })
    }

    fn header(self) -> String {
        format!("{HEADER}{}:{}", self.generation, self.count)
    }

    fn account(self, account: &str, index: usize) -> String {
        format!("{account}#{}.{index}", self.generation)
    }
}

pub struct PartedBackend<B> {
    inner: B,
    max_units: usize,
}

impl<B: CredentialBackend> PartedBackend<B> {
    pub const fn new(inner: B, max_units: usize) -> Self {
        Self { inner, max_units }
    }

    /// The parts the account's stored value is kept in, or none when it is stored whole.
    fn stored_parts(&self, account: &str) -> Result<Option<Parts>, BackendError> {
        Ok(self
            .inner
            .read(account)?
            .and_then(|value| Parts::parse(&value)))
    }

    fn remove_parts(&self, account: &str, parts: Option<Parts>) -> Result<(), BackendError> {
        let Some(parts) = parts else { return Ok(()) };
        for index in 1..=parts.count {
            self.inner.remove(&parts.account(account, index))?;
        }
        Ok(())
    }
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
    fn read(&self, account: &str) -> Result<Option<String>, BackendError> {
        let Some(stored) = self.inner.read(account)? else {
            return Ok(None);
        };
        let Some(parts) = Parts::parse(&stored) else {
            return Ok(Some(stored));
        };
        let mut value = String::new();
        for index in 1..=parts.count {
            // A value that can't be read whole reads as missing, never as part of itself, so the
            // person can enter it again; the next write replaces the header and its parts.
            let Some(part) = self.inner.read(&parts.account(account, index))? else {
                return Ok(None);
            };
            value.push_str(&part);
        }
        Ok(Some(value))
    }

    fn write(&self, account: &str, value: &str) -> Result<(), BackendError> {
        let previous = self.stored_parts(account)?;
        if value.encode_utf16().count() <= self.max_units {
            self.inner.write(account, value)?;
            return self.remove_parts(account, previous);
        }
        let pieces = split_units(value, self.max_units);
        let parts = Parts {
            generation: previous.map_or(1, |parts| parts.generation.wrapping_add(1)),
            count: pieces.len(),
        };
        for (index, piece) in pieces.iter().enumerate() {
            self.inner
                .write(&parts.account(account, index + 1), piece)?;
        }
        // The new parts are all there, so one header write switches the value to them.
        self.inner.write(account, &parts.header())?;
        self.remove_parts(account, previous)
    }

    fn remove(&self, account: &str) -> Result<(), BackendError> {
        let parts = self.stored_parts(account)?;
        // The header goes first: once it is gone the value reads as missing, and a part left
        // behind by a later failure is never read.
        self.inner.remove(account)?;
        self.remove_parts(account, parts)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{collections::HashMap, sync::Mutex};

    /// A store that refuses values longer than Windows Credential Manager keeps, and fails every
    /// write once `writes_left` runs out, as a crash or a refused write would stop one.
    #[derive(Default)]
    struct LimitedBackend {
        values: Mutex<HashMap<String, String>>,
        writes_left: Mutex<Option<usize>>,
    }

    impl LimitedBackend {
        fn accounts(&self) -> Vec<String> {
            let mut accounts: Vec<_> = self.values.lock().unwrap().keys().cloned().collect();
            accounts.sort();
            accounts
        }

        fn fail_after(&self, writes: usize) {
            *self.writes_left.lock().unwrap() = Some(writes);
        }
    }

    impl CredentialBackend for LimitedBackend {
        fn read(&self, account: &str) -> Result<Option<String>, BackendError> {
            Ok(self.values.lock().unwrap().get(account).cloned())
        }

        fn write(&self, account: &str, value: &str) -> Result<(), BackendError> {
            if let Some(left) = self.writes_left.lock().unwrap().as_mut() {
                if *left == 0 {
                    return Err(BackendError::Failed);
                }
                *left -= 1;
            }
            if value.encode_utf16().count() > WINDOWS_MAX_UNITS {
                return Err(BackendError::TooLong);
            }
            self.values
                .lock()
                .unwrap()
                .insert(account.to_owned(), value.to_owned());
            Ok(())
        }

        fn remove(&self, account: &str) -> Result<(), BackendError> {
            self.values.lock().unwrap().remove(account);
            Ok(())
        }
    }

    const ACCOUNT: &str = "v1:chatgpt:default:api-key";

    fn backend() -> PartedBackend<LimitedBackend> {
        PartedBackend::new(LimitedBackend::default(), WINDOWS_MAX_UNITS)
    }

    /// About the size of a ChatGPT sign-in: a 1.7k access token, a refresh token, and the rest.
    fn sign_in(token: char) -> String {
        format!(
            r#"{{"access":"{}","refresh":"{}","expires":1764000000000,"accountId":"acc","email":"ä@example.com"}}"#,
            token.to_string().repeat(1750),
            "r".repeat(211)
        )
    }

    fn part(generation: u32, index: usize) -> String {
        format!("{ACCOUNT}#{generation}.{index}")
    }

    #[test]
    fn the_unparted_store_refuses_a_sign_in() {
        assert_eq!(
            LimitedBackend::default().write(ACCOUNT, &sign_in('a')),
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
        let value = sign_in('a');
        backend.write(ACCOUNT, &value).unwrap();
        assert_eq!(
            backend.inner.accounts(),
            vec![ACCOUNT.to_owned(), part(1, 1), part(1, 2)]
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
    fn each_write_moves_to_new_parts_and_removes_the_old_ones() {
        let backend = backend();
        backend.write(ACCOUNT, &"x".repeat(3000)).unwrap();
        assert_eq!(backend.inner.accounts().len(), 4);
        backend.write(ACCOUNT, &sign_in('b')).unwrap();
        assert_eq!(
            backend.inner.accounts(),
            vec![ACCOUNT.to_owned(), part(2, 1), part(2, 2)]
        );
        assert_eq!(backend.read(ACCOUNT).unwrap(), Some(sign_in('b')));
        backend.write(ACCOUNT, "sk-short").unwrap();
        assert_eq!(backend.inner.accounts(), vec![ACCOUNT.to_owned()]);
        assert_eq!(backend.read(ACCOUNT).unwrap().as_deref(), Some("sk-short"));
    }

    #[test]
    fn an_interrupted_rewrite_keeps_the_old_value() {
        let backend = backend();
        backend.write(ACCOUNT, &sign_in('a')).unwrap();
        // Every point the next write can stop at: after no part, after one, after both.
        for writes in 0..=2 {
            backend.inner.fail_after(writes);
            assert!(backend.write(ACCOUNT, &sign_in('b')).is_err());
            assert_eq!(backend.read(ACCOUNT).unwrap(), Some(sign_in('a')));
        }
        // Once the header is written, the new value is read whole.
        backend.inner.fail_after(3);
        backend.write(ACCOUNT, &sign_in('b')).unwrap();
        assert_eq!(backend.read(ACCOUNT).unwrap(), Some(sign_in('b')));
    }

    #[test]
    fn removing_removes_every_part() {
        let backend = backend();
        backend.write(ACCOUNT, &sign_in('a')).unwrap();
        backend.remove(ACCOUNT).unwrap();
        assert!(backend.inner.accounts().is_empty());
        assert_eq!(backend.read(ACCOUNT).unwrap(), None);
    }

    #[test]
    fn a_value_missing_a_part_reads_as_missing_and_can_be_written_again() {
        let backend = backend();
        backend.write(ACCOUNT, &sign_in('a')).unwrap();
        backend.inner.remove(&part(1, 2)).unwrap();
        assert_eq!(backend.read(ACCOUNT), Ok(None));
        assert!(!backend.exists(ACCOUNT).unwrap());
        backend.write(ACCOUNT, &sign_in('b')).unwrap();
        assert_eq!(backend.read(ACCOUNT).unwrap(), Some(sign_in('b')));
        assert_eq!(
            backend.inner.accounts(),
            vec![ACCOUNT.to_owned(), part(2, 1), part(2, 2)]
        );
    }
}
