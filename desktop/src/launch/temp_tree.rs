//! A temporary directory tree for the launch tests.

use std::path::{Path, PathBuf};

use tempfile::TempDir;

/// A unique directory under the system temp dir, removed when the tree drops.
pub struct TempTree(TempDir);

impl TempTree {
    pub fn new() -> Self {
        Self(tempfile::tempdir().expect("create the temp tree"))
    }

    pub fn path(&self) -> &Path {
        self.0.path()
    }

    /// Writes an empty JSON document at `relative`, creating its folders.
    pub fn file(&self, relative: &str) -> PathBuf {
        let path = self.path().join(relative);
        std::fs::create_dir_all(path.parent().expect("a parent")).expect("create dirs");
        std::fs::write(&path, b"{}").expect("write the fixture");
        path
    }
}
