use url::Url;

/// Links the editor sends to the system browser or mail app. Anything else, such as `file:` or
/// another app's scheme, is refused rather than handed to the operating system.
const EXTERNAL_SCHEMES: [&str; 3] = ["http", "https", "mailto"];

/// Why a link was not opened, as the editor shows it.
#[derive(Debug, thiserror::Error, serde_with::SerializeDisplay)]
pub enum OpenerError {
    #[error("The link is not a valid address")]
    NotAnAddress,
    #[error("The link does not open in a browser")]
    NotForBrowser,
    #[cfg(not(feature = "native-test"))]
    #[error(transparent)]
    Opener(#[from] tauri_plugin_opener::Error),
    #[cfg(feature = "native-test")]
    #[error("Native test opener state is unavailable")]
    NativeTestState,
}

fn external_url(url: &str) -> Result<Url, OpenerError> {
    let parsed = Url::parse(url).map_err(|_| OpenerError::NotAnAddress)?;
    if EXTERNAL_SCHEMES.contains(&parsed.scheme()) {
        Ok(parsed)
    } else {
        Err(OpenerError::NotForBrowser)
    }
}

/// Native-test builds record the links they would open, so a test can read the sign-in address
/// without a browser window opening on the machine running it.
#[cfg(feature = "native-test")]
#[derive(Default)]
pub struct OpenedExternalUrls(pub std::sync::Mutex<Vec<String>>);

#[cfg(not(feature = "native-test"))]
#[tauri::command]
pub fn open_external_url<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    url: String,
) -> Result<(), OpenerError> {
    use tauri_plugin_opener::OpenerExt;

    let url = external_url(&url)?;
    Ok(app.opener().open_url(url.as_str(), None::<&str>)?)
}

#[cfg(feature = "native-test")]
#[tauri::command]
pub fn open_external_url(
    state: tauri::State<OpenedExternalUrls>,
    url: String,
) -> Result<(), OpenerError> {
    let url = external_url(&url)?;
    state
        .0
        .lock()
        .map_err(|_| OpenerError::NativeTestState)?
        .push(url.into());
    Ok(())
}

/// Sends a page the editor opens in a new window, through `window.open`, to the system browser
/// as `open_external_url` does. The webview opens no window of its own; without this handler it
/// would drop the request and the link would do nothing.
pub fn open_new_window_externally<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> impl Fn(tauri::Url, tauri::webview::NewWindowFeatures) -> tauri::webview::NewWindowResponse<R>
       + Send
       + 'static {
    move |url, _| {
        #[cfg(not(feature = "native-test"))]
        let opened = open_external_url(app.clone(), url.to_string());
        #[cfg(feature = "native-test")]
        let opened = {
            use tauri::Manager;
            open_external_url(app.state::<OpenedExternalUrls>(), url.to_string())
        };
        if let Err(error) = opened {
            eprintln!("[opener] {url}: {error}");
        }
        tauri::webview::NewWindowResponse::Deny
    }
}

#[cfg(feature = "native-test")]
#[tauri::command]
pub fn take_native_test_opened_urls(state: tauri::State<OpenedExternalUrls>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut urls| urls.drain(..).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::external_url;

    #[test]
    fn opens_web_and_mail_links_only() {
        assert!(external_url("https://cloud.example.com/auth/device?user_code=ABCD").is_ok());
        assert!(external_url("http://192.168.1.20:3000/account").is_ok());
        assert!(external_url("mailto:team@example.com").is_ok());
        for url in [
            "file:///etc/passwd",
            "openpencil://open?file=a.pen",
            "javascript:alert(1)",
            "not a link",
        ] {
            assert!(external_url(url).is_err(), "{url}");
        }
    }
}
