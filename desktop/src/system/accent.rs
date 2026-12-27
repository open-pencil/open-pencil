//! The desktop's accent colour, for the System accent in Settings (`src/app/shell/accent/system.ts`):
//! macOS's `controlAccentColor`, Windows' accent from `UISettings`, and on Linux the desktop
//! portal's `org.freedesktop.appearance` `accent-color`, which GNOME 47 and Plasma 6 set. It is
//! read as the app starts and again whenever it changes, and announced as `system-accent-color`; a
//! desktop without an accent announces none, and the app keeps its default.

use super::announced::Announced;

/// An sRGB colour as `#RRGGBB`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(transparent)]
pub struct AccentColor(String);

impl AccentColor {
    fn from_bytes(red: u8, green: u8, blue: u8) -> Self {
        Self(format!("#{red:02X}{green:02X}{blue:02X}"))
    }

    /// From sRGB channels between 0 and 1, or `None` when one is outside that range, which is how
    /// the portal says the desktop has no accent.
    #[cfg_attr(
        all(windows, not(test)),
        expect(dead_code, reason = "Windows gives bytes")
    )]
    fn from_unit(red: f64, green: f64, blue: f64) -> Option<Self> {
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "a channel between 0 and 1 rounds to a byte between 0 and 255"
        )]
        let byte = |channel: f64| {
            (0.0..=1.0)
                .contains(&channel)
                .then(|| (channel * 255.0).round() as u8)
        };
        Some(Self::from_bytes(byte(red)?, byte(green)?, byte(blue)?))
    }
}

/// Reads the accent now and follows its changes.
pub fn watch<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::Manager;

    app.manage(Announced::<AccentColor>::new("system-accent-color"));
    platform::watch(app.clone());
}

/// The desktop's accent colour, where it has one.
#[tauri::command]
pub fn system_accent_color<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Option<AccentColor> {
    use tauri::Manager;

    app.try_state::<Announced<AccentColor>>()?.get()
}

#[cfg_attr(
    not(any(target_os = "macos", windows, target_os = "linux")),
    expect(dead_code, reason = "no other platform has an accent to follow")
)]
fn announce<R: tauri::Runtime>(app: &tauri::AppHandle<R>, color: Option<AccentColor>) {
    use tauri::Manager;

    app.state::<Announced<AccentColor>>().announce(app, color);
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{announce, AccentColor};
    use objc2_app_kit::{NSColor, NSColorSpace};
    use objc2_core_foundation::{
        CFDictionary, CFNotificationCenter, CFNotificationName, CFNotificationSuspensionBehavior,
        CFString,
    };
    use std::ffi::c_void;
    use std::ptr;
    use std::sync::OnceLock;

    /// Announces the accent again; the notification callback cannot carry the app handle.
    static REREAD: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

    fn read() -> Option<AccentColor> {
        let color =
            NSColor::controlAccentColor().colorUsingColorSpace(&NSColorSpace::sRGBColorSpace())?;
        AccentColor::from_unit(
            color.redComponent(),
            color.greenComponent(),
            color.blueComponent(),
        )
    }

    unsafe extern "C-unwind" fn changed(
        _center: *mut CFNotificationCenter,
        _observer: *mut c_void,
        _name: *const CFNotificationName,
        _object: *const c_void,
        _info: *const CFDictionary,
    ) {
        if let Some(reread) = REREAD.get() {
            reread();
        }
    }

    /// `AppKit` posts `NSSystemColorsDidChangeNotification` on the app's own center, which Core
    /// Foundation's local center is, when the user picks another accent.
    pub fn watch<R: tauri::Runtime>(app: tauri::AppHandle<R>) {
        announce(&app, read());
        if REREAD
            .set(Box::new(move || announce(&app, read())))
            .is_err()
        {
            return;
        }
        let Some(center) = CFNotificationCenter::local_center() else {
            return;
        };
        let name = CFString::from_static_str("NSSystemColorsDidChangeNotification");
        // SAFETY: the callback reads none of its arguments, and the observer stays registered
        // for as long as the app runs.
        unsafe {
            center.add_observer(
                ptr::null(),
                Some(changed),
                Some(&name),
                ptr::null(),
                CFNotificationSuspensionBehavior::DeliverImmediately,
            );
        }
    }
}

#[cfg(windows)]
mod platform {
    use super::{announce, AccentColor};
    use windows::Foundation::TypedEventHandler;
    use windows::UI::ViewManagement::{UIColorType, UISettings};

    /// The settings object whose `ColorValuesChanged` the app listens to: Windows raises the event
    /// only while the object stays alive, so the app keeps it for as long as it runs.
    struct Listening(#[expect(dead_code, reason = "kept alive, never read")] UISettings);

    fn read(settings: &UISettings) -> Option<AccentColor> {
        let color = settings.GetColorValue(UIColorType::Accent).ok()?;
        Some(AccentColor::from_bytes(color.R, color.G, color.B))
    }

    /// `UISettings` tells of a new accent through `ColorValuesChanged`.
    pub fn watch<R: tauri::Runtime>(app: tauri::AppHandle<R>) {
        use tauri::Manager;

        let Ok(settings) = UISettings::new() else {
            return;
        };
        let changed_app = app.clone();
        let handler =
            TypedEventHandler::<UISettings, windows::core::IInspectable>::new(move |sender, _| {
                if let Ok(settings) = sender.ok() {
                    announce(&changed_app, read(settings));
                }
                Ok(())
            });
        // Listening first, so a change while the accent is read still arrives.
        let listening = settings.ColorValuesChanged(&handler).is_ok();
        announce(&app, read(&settings));
        if listening {
            app.manage(Listening(settings));
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::{announce, AccentColor};
    use zbus::blocking::{Connection, Proxy};
    use zbus::zvariant::{OwnedValue, Value};

    const NAMESPACE: &str = "org.freedesktop.appearance";
    const KEY: &str = "accent-color";

    /// The portal's `(ddd)` colour, which `SettingChanged` wraps in a variant.
    fn decode(value: &Value<'_>) -> Option<AccentColor> {
        match value {
            Value::Value(inner) => decode(inner),
            Value::Structure(color) => match color.fields() {
                [Value::F64(red), Value::F64(green), Value::F64(blue)] => {
                    AccentColor::from_unit(*red, *green, *blue)
                }
                _ => None,
            },
            _ => None,
        }
    }

    /// Follows the portal's setting on a thread of its own, since its signals block.
    pub fn watch<R: tauri::Runtime>(app: tauri::AppHandle<R>) {
        std::thread::spawn(move || {
            if let Err(error) = follow(&app) {
                eprintln!("[accent] the desktop portal's settings are not available: {error}");
            }
        });
    }

    fn follow<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> zbus::Result<()> {
        let connection = Connection::session()?;
        let settings = Proxy::new(
            &connection,
            "org.freedesktop.portal.Desktop",
            "/org/freedesktop/portal/desktop",
            "org.freedesktop.portal.Settings",
        )?;
        // Listening first, so a change while the setting is read still arrives.
        let changes = settings.receive_signal("SettingChanged")?;
        let current: Option<OwnedValue> = settings.call("ReadOne", &(NAMESPACE, KEY)).ok();
        announce(app, current.as_deref().and_then(decode));
        for message in changes {
            let Ok((namespace, key, value)) =
                message.body().deserialize::<(String, String, OwnedValue)>()
            else {
                continue;
            };
            if namespace == NAMESPACE && key == KEY {
                announce(app, decode(&value));
            }
        }
        Ok(())
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod platform {
    pub fn watch<R: tauri::Runtime>(_app: tauri::AppHandle<R>) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_channels_as_hex() {
        assert_eq!(AccentColor::from_bytes(53, 132, 228).0, "#3584E4");
        assert_eq!(
            AccentColor::from_unit(0.207_843, 0.517_647, 0.894_118),
            Some(AccentColor("#3584E4".into()))
        );
    }

    #[test]
    fn reads_a_channel_outside_zero_and_one_as_no_accent() {
        assert_eq!(AccentColor::from_unit(-1.0, -1.0, -1.0), None);
        assert_eq!(AccentColor::from_unit(0.5, 1.5, 0.5), None);
    }
}
