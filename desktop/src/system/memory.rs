//! How short of memory the system is, for the editor to give back what it can rebuild
//! (`src/app/shell/memory/pressure.ts`): macOS's memory pressure level, the Linux kernel's memory
//! pressure stall information, and Windows' low-memory resource notification with the share of
//! memory in use. The level is read as the app starts and every few seconds after, and announced as
//! `memory-pressure` when it changes: at once when it rises, and only once it has stayed lower for a
//! while when it falls. A system that tells none stays `normal`.

use super::announced::Announced;
use std::time::Duration;

/// How short of memory the system is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MemoryPressure {
    Normal,
    /// Memory is getting short: caches that can be rebuilt are worth giving back.
    Warning,
    /// The system is swapping hard or about to end processes.
    Critical,
}

/// How often the level is read; the systems update theirs every few seconds too.
const POLL_INTERVAL: Duration = Duration::from_secs(5);

/// How many lower readings in a row step the level down. Giving memory back eases the pressure that
/// asked for it, so a level that fell at the first lower reading would rise again a moment later.
const SETTLE_READS: u32 = 6;

/// The level to announce: a rise at once, a fall once it has been read `SETTLE_READS` times in a row.
#[derive(Default)]
struct Settled {
    level: Option<MemoryPressure>,
    lower_reads: u32,
}

impl Settled {
    /// The level to announce after reading `read`, or `None` while the announced one stands.
    fn next(&mut self, read: MemoryPressure) -> Option<MemoryPressure> {
        match self.level {
            Some(level) if read == level => {
                self.lower_reads = 0;
                return None;
            }
            Some(level) if read < level => {
                self.lower_reads += 1;
                if self.lower_reads < SETTLE_READS {
                    return None;
                }
            }
            _ => {}
        }
        self.lower_reads = 0;
        self.level = Some(read);
        Some(read)
    }
}

/// Reads the level now and follows its changes on a thread of its own.
pub fn watch<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::Manager;

    app.manage(Announced::<MemoryPressure>::new("memory-pressure"));
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("memory-pressure".into())
        .spawn(move || {
            let mut settled = Settled::default();
            loop {
                let read = platform::read().unwrap_or(MemoryPressure::Normal);
                if let Some(level) = settled.next(read) {
                    app.state::<Announced<MemoryPressure>>()
                        .announce(&app, Some(level));
                }
                std::thread::sleep(POLL_INTERVAL);
            }
        });
    if let Err(error) = spawned {
        eprintln!("[memory] could not follow memory pressure: {error}");
    }
}

/// The system's memory pressure, as last read.
#[tauri::command]
pub fn memory_pressure<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Option<MemoryPressure> {
    use tauri::Manager;

    app.try_state::<Announced<MemoryPressure>>()?.get()
}

/// macOS's `kern.memorystatus_vm_pressure_level`, which its memory pressure notifications report:
/// 1 normal, 2 warning, 4 critical.
#[cfg_attr(
    all(not(target_os = "macos"), not(test)),
    expect(dead_code, reason = "macOS alone reports this level")
)]
const fn from_darwin_level(level: i32) -> MemoryPressure {
    match level {
        4 => MemoryPressure::Critical,
        2 => MemoryPressure::Warning,
        _ => MemoryPressure::Normal,
    }
}

/// The share of the last ten seconds some, or all, tasks stalled waiting for memory, past which
/// the kernel's `/proc/pressure/memory` reads as a warning, or as critical.
const PSI_WARNING_SOME: f64 = 10.0;
const PSI_CRITICAL_FULL: f64 = 10.0;

/// The level `/proc/pressure/memory` gives, from its `some` and `full` lines' `avg10`.
#[cfg_attr(
    all(not(target_os = "linux"), not(test)),
    expect(dead_code, reason = "Linux alone reports pressure stall information")
)]
fn from_pressure_stall(text: &str) -> Option<MemoryPressure> {
    let avg10 = |kind: &str| {
        text.lines()
            .find(|line| line.starts_with(kind))?
            .split_whitespace()
            .find_map(|field| field.strip_prefix("avg10="))?
            .parse::<f64>()
            .ok()
    };
    let some = avg10("some ")?;
    let full = avg10("full ").unwrap_or(0.0);
    Some(if full >= PSI_CRITICAL_FULL {
        MemoryPressure::Critical
    } else if some >= PSI_WARNING_SOME {
        MemoryPressure::Warning
    } else {
        MemoryPressure::Normal
    })
}

/// The share of physical memory in use past which Windows' low-memory signal reads as critical.
const WINDOWS_CRITICAL_LOAD: u32 = 95;

/// The level Windows gives: its low-memory resource notification, and how much memory is in use.
#[cfg_attr(
    all(not(windows), not(test)),
    expect(dead_code, reason = "Windows alone reports these")
)]
const fn from_windows(low_memory: bool, memory_load: u32) -> MemoryPressure {
    if low_memory && memory_load >= WINDOWS_CRITICAL_LOAD {
        MemoryPressure::Critical
    } else if low_memory {
        MemoryPressure::Warning
    } else {
        MemoryPressure::Normal
    }
}

/// Asks WebView2 to keep less in memory while the window is minimized or hidden, as Microsoft
/// advises for an inactive webview that still runs its scripts, and back to normal once it shows.
#[cfg(windows)]
pub fn follow_window<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    let observed = window.clone();
    let low = Arc::new(AtomicBool::new(false));
    window.on_window_event(move |event| {
        if !matches!(
            event,
            tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(_)
        ) {
            return;
        }
        let inactive =
            observed.is_minimized().unwrap_or(false) || !observed.is_visible().unwrap_or(true);
        if low.swap(inactive, Ordering::Relaxed) == inactive {
            return;
        }
        let _ = observed.with_webview(move |webview| {
            if let Err(error) = webview_target::set(&webview.controller(), inactive) {
                eprintln!("[memory] could not change the webview's memory target: {error}");
            }
        });
    });
}

#[cfg(windows)]
mod webview_target {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows::core::Interface;

    /// Sets the webview's memory usage target: low while the window is out of view.
    pub fn set(controller: &ICoreWebView2Controller, low: bool) -> windows::core::Result<()> {
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        // SAFETY: the controller is Tauri's own; WebView2 runtimes before 114 lack the interface,
        // which `cast` reports as an error.
        unsafe {
            let webview: ICoreWebView2_19 = controller.CoreWebView2()?.cast()?;
            webview.SetMemoryUsageTargetLevel(level)
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{from_darwin_level, MemoryPressure};

    pub fn read() -> Option<MemoryPressure> {
        let mut level: libc::c_int = 0;
        let mut size = size_of::<libc::c_int>();
        // SAFETY: the name is NUL-terminated, and `level` is an int of the size passed in.
        let result = unsafe {
            libc::sysctlbyname(
                c"kern.memorystatus_vm_pressure_level".as_ptr(),
                (&raw mut level).cast(),
                &raw mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        (result == 0).then(|| from_darwin_level(level))
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::{from_pressure_stall, MemoryPressure};

    pub fn read() -> Option<MemoryPressure> {
        from_pressure_stall(&std::fs::read_to_string("/proc/pressure/memory").ok()?)
    }
}

#[cfg(windows)]
mod platform {
    use super::{from_windows, MemoryPressure};
    use std::sync::OnceLock;
    use windows::core::BOOL;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::Memory::{
        CreateMemoryResourceNotification, LowMemoryResourceNotification,
        QueryMemoryResourceNotification,
    };
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    /// The notification handle, made once and kept for the app's life.
    struct Notification(HANDLE);
    // SAFETY: the handle is only queried, which Windows allows from any thread.
    unsafe impl Send for Notification {}
    // SAFETY: as for `Send`; nothing changes the handle once it is made.
    unsafe impl Sync for Notification {}

    fn low_memory() -> Option<bool> {
        static NOTIFICATION: OnceLock<Option<Notification>> = OnceLock::new();
        let notification = NOTIFICATION.get_or_init(|| {
            // SAFETY: creates a handle Windows owns; it is never closed while the app runs.
            unsafe { CreateMemoryResourceNotification(LowMemoryResourceNotification) }
                .ok()
                .map(Notification)
        });
        let handle = notification.as_ref()?.0;
        let mut state = BOOL::default();
        // SAFETY: the handle came from `CreateMemoryResourceNotification`.
        unsafe { QueryMemoryResourceNotification(handle, &raw mut state) }.ok()?;
        Some(state.as_bool())
    }

    fn memory_load() -> Option<u32> {
        let mut status = MEMORYSTATUSEX {
            dwLength: u32::try_from(size_of::<MEMORYSTATUSEX>()).ok()?,
            ..Default::default()
        };
        // SAFETY: `status` is sized as its `dwLength` says.
        unsafe { GlobalMemoryStatusEx(&raw mut status) }.ok()?;
        Some(status.dwMemoryLoad)
    }

    pub fn read() -> Option<MemoryPressure> {
        Some(from_windows(low_memory()?, memory_load().unwrap_or(0)))
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
mod platform {
    use super::MemoryPressure;

    pub const fn read() -> Option<MemoryPressure> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn darwin_levels_map_to_pressure() {
        assert_eq!(from_darwin_level(1), MemoryPressure::Normal);
        assert_eq!(from_darwin_level(2), MemoryPressure::Warning);
        assert_eq!(from_darwin_level(4), MemoryPressure::Critical);
        assert_eq!(from_darwin_level(0), MemoryPressure::Normal);
    }

    #[test]
    fn pressure_stall_reads_some_and_full() {
        let calm = "some avg10=0.00 avg60=0.00 avg300=0.00 total=0\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n";
        assert_eq!(from_pressure_stall(calm), Some(MemoryPressure::Normal));
        let stalling = "some avg10=12.50 avg60=3.00 avg300=1.00 total=5\nfull avg10=2.00 avg60=0.00 avg300=0.00 total=1\n";
        assert_eq!(from_pressure_stall(stalling), Some(MemoryPressure::Warning));
        let thrashing = "some avg10=40.00 avg60=20.00 avg300=5.00 total=9\nfull avg10=15.00 avg60=4.00 avg300=1.00 total=4\n";
        assert_eq!(
            from_pressure_stall(thrashing),
            Some(MemoryPressure::Critical)
        );
        assert_eq!(from_pressure_stall(""), None);
    }

    #[test]
    fn a_rise_is_announced_at_once_and_a_fall_once_it_lasts() {
        use MemoryPressure::{Critical, Normal, Warning};
        let mut settled = Settled::default();
        assert_eq!(settled.next(Normal), Some(Normal));
        assert_eq!(settled.next(Warning), Some(Warning));
        for _ in 1..SETTLE_READS {
            assert_eq!(settled.next(Normal), None);
        }
        // A reading back at the level starts the count again.
        assert_eq!(settled.next(Warning), None);
        for _ in 1..SETTLE_READS {
            assert_eq!(settled.next(Normal), None);
        }
        assert_eq!(settled.next(Normal), Some(Normal));
        assert_eq!(settled.next(Critical), Some(Critical));
        assert_eq!(settled.next(Warning), None);
    }

    #[test]
    fn windows_low_memory_is_a_warning_until_memory_is_nearly_full() {
        assert_eq!(from_windows(false, 99), MemoryPressure::Normal);
        assert_eq!(from_windows(true, 80), MemoryPressure::Warning);
        assert_eq!(from_windows(true, 96), MemoryPressure::Critical);
    }
}
