//! A temporary directory tree for the launch tests.

use std::path::PathBuf;

/// A unique directory under the system temp dir, removed by `TempTree::drop`.
/// std only: the crate has no dev-dependency on a tempdir helper.
pub struct TempTree(pub PathBuf);

impl TempTree {
    pub fn new(tag: &str) -> Self {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock before the epoch")
            .as_nanos();
        let root = std::env::temp_dir().join(format!("openpencil-{tag}-{unique}"));
        std::fs::create_dir_all(&root).expect("create the temp tree");
        Self(root)
    }

    pub fn file(&self, relative: &str) -> PathBuf {
        let path = self.0.join(relative);
        std::fs::create_dir_all(path.parent().expect("a parent")).expect("create dirs");
        std::fs::write(&path, b"{}").expect("write the fixture");
        path
    }
}

impl Drop for TempTree {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
