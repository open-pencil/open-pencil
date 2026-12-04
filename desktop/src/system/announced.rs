//! Values the desktop side keeps for the page and announces when they change, such as the window
//! buttons and the system accent colour; the page listens and then reads
//! (`src/app/shell/title-bar/follow.ts`).

use std::sync::Mutex;

/// The latest value, which a command answers with, each change of it also sent as an event.
pub struct Announced<T>(Mutex<Option<T>>);

impl<T> Default for Announced<T> {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}

impl<T: Clone + serde::Serialize> Announced<T> {
    /// The latest value, if there is one.
    pub fn get(&self) -> Option<T> {
        self.0.lock().ok()?.clone()
    }

    /// Keeps `value` and sends it to the page as `event`.
    pub fn announce<R: tauri::Runtime>(
        &self,
        app: &tauri::AppHandle<R>,
        event: &str,
        value: Option<T>,
    ) {
        use tauri::Emitter;

        if let Ok(mut current) = self.0.lock() {
            current.clone_from(&value);
        }
        let _ = app.emit(event, value);
    }
}
