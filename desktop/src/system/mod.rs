//! The operating system around the editor window: its WebView, environment, browser, and
//! window.

pub mod accent;
pub mod announced;
pub mod crash;
pub mod env;
pub mod frame;
pub mod memory;
#[cfg(target_os = "macos")]
pub mod occlusion;
pub mod opener;
#[cfg(target_os = "macos")]
pub mod refresh_rate;
#[cfg(windows)]
pub mod snap_layouts;
#[cfg(target_os = "macos")]
pub mod window;
pub mod windows;
#[cfg(target_os = "macos")]
pub mod zoom;
