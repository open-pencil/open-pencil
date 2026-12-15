//! Values the desktop side keeps for the page and announces when they change, such as the window
//! buttons and the system accent colour; the page listens and then reads
//! (`src/app/tauri/follow.ts`).

use parking_lot::Mutex;

/// The latest value, which a command answers with, each change of it also sent as `event`.
pub struct Announced<T> {
    event: &'static str,
    latest: Mutex<Option<T>>,
}

impl<T: Clone + serde::Serialize> Announced<T> {
    /// A value not yet read, announced as `event`.
    pub const fn new(event: &'static str) -> Self {
        Self {
            event,
            latest: Mutex::new(None),
        }
    }

    /// The latest value, if there is one.
    pub fn get(&self) -> Option<T> {
        self.latest.lock().clone()
    }

    /// Keeps `value` and sends it to the page.
    pub fn announce<R: tauri::Runtime>(&self, app: &tauri::AppHandle<R>, value: Option<T>) {
        use tauri::Emitter;

        self.latest.lock().clone_from(&value);
        let _ = app.emit(self.event, value);
    }
}
