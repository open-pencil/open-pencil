mod agents;
mod android_save;
mod capabilities;
mod credentials;
mod explicit_sync;
mod files;
mod fonts;
mod icons;
mod launch;
#[cfg(desktop)]
mod menu;
mod network;
#[cfg(target_os = "linux")]
mod pinch;
mod system;
mod updates;

use capabilities::DesktopCapabilities;
use credentials::{
    credential_access_paused, credential_read, credential_remove, credential_retry_access,
    credential_status, credential_store_availability, credential_write,
};
use fonts::{list_system_fonts, load_system_font};
use launch::args;
#[cfg(desktop)]
use menu::events::handle_menu_event;
#[cfg(desktop)]
use menu::{
    install_app_menu, native_menu_checked, set_native_menu_checked, set_native_menu_disabled,
    set_native_menu_features, NativeMenuInputs, NativeMenuState,
};
use network::http::{cancel_http_request, proxy_http_request, ProxyHttpRequests};
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(target_os = "macos")]
use system::window::show_main_window;
#[cfg(desktop)]
use tauri::Emitter;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before anything starts GTK or EGL, which read the variable once: WebKitGTK before 2.54.2
    // crashes on Wayland with NVIDIA otherwise (`explicit_sync`).
    #[cfg(target_os = "linux")]
    explicit_sync::disable_nvidia_explicit_sync();

    let capabilities = DesktopCapabilities::from_env();
    // `fix-path-env` forks a login shell to rebuild $PATH — there is no /bin/sh on Android,
    // so it must never run there. On desktop both only help find host programs; a sandbox
    // that cannot run them has no use for the login shell either.
    #[cfg(desktop)]
    if capabilities.host_processes {
        let _ = fix_path_env::fix();
        agents::path::augment_process_path();
    }

    let mut builder = tauri::Builder::default();

    // Self-update only exists on desktop; the frontend calls the updater plugin
    // unconditionally, so the Rust side must be there to answer there.
    #[cfg(desktop)]
    if capabilities.self_update {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    #[cfg(feature = "native-test")]
    {
        builder = builder
            .manage(system::opener::OpenedExternalUrls::default())
            .plugin(tauri_plugin_wdio_webdriver::init());
    }

    #[cfg(all(
        any(target_os = "macos", windows, target_os = "linux"),
        not(feature = "native-test")
    ))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            launch::queue_deep_links(app, args::deep_links_from_args(&args));
            launch::queue_open_paths(
                app,
                args::open_paths_from_args(args, std::path::Path::new(&cwd)),
            );
        }));
    }

    // Deep links are a desktop feature for now. On Android the plugin also installs
    // intent handlers that only make sense with platform-specific config.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_deep_link::init());
    }

    // The native-menu commands read this state; without it they error on desktop.
    #[cfg(desktop)]
    let builder = builder.manage(NativeMenuState(Mutex::new(NativeMenuInputs::default())));

    // Route native menu selections to the frontend. Without this, Settings / Quit /
    // Check for Updates clicks do nothing on desktop.
    #[cfg(desktop)]
    let builder = builder.on_menu_event(|app, event| {
        handle_menu_event(app, event.id().0.as_str());
    });

    // Saving goes through the platform's document picker, which hands back a `content://`
    // URI that `std::fs` cannot open. The Kotlin side owns that write.
    #[cfg(target_os = "android")]
    {
        builder = builder.plugin(
            tauri::plugin::Builder::<_, ()>::new("android-save")
                .setup(|app, api| {
                    let bridge = android_save::init(&api)
                        .map_err(|error| std::io::Error::other(error))?;
                    app.manage(bridge);
                    Ok(())
                })
                .build(),
        );
    }

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .on_web_content_process_terminate(system::window::reload_after_page_process_ended);
    }

    builder
        .manage(capabilities)
        .manage(launch::PendingOpen::default())
        .manage(ProxyHttpRequests::default())
        .manage(network::oauth::ChatGPTOAuthLoopback::default())
        .manage(launch::PendingRooms::default())
        .manage(launch::PendingCloudLinks::default())
        .invoke_handler(tauri::generate_handler![
            agents::lookup::agent_lookup,
            agents::lookup::agent_workspace,
            android_save::write_content_uri,
            android_save::content_uri_display_name,
            files::fig::compress_fig_canvas,
            network::oauth::chatgpt_oauth_listen,
            network::oauth::chatgpt_oauth_wait,
            network::oauth::chatgpt_oauth_cancel,
            network::page::render_web_page,
            network::page::cancel_web_page_render,
            credential_read,
            credential_access_paused,
            credential_retry_access,
            credential_remove,
            credential_status,
            credential_store_availability,
            credential_write,
            agents::mcp::mcp_lookup,
            agents::skills::skill_folders,
            agents::skills::project_skill_folders,
            agents::skills::skill_folder_file,
            #[cfg(feature = "native-test")]
            launch::native_test_open_deep_link,
            system::opener::open_external_url,
            #[cfg(feature = "native-test")]
            system::opener::take_native_test_opened_urls,
            launch::paths::path_matches_suffix,
            list_system_fonts,
            load_system_font,
            icons::sf_symbols_catalogue,
            icons::sf_symbols_render,
            proxy_http_request,
            cancel_http_request,
            files::recent::set_recent_files,
            #[cfg(desktop)]
            set_native_menu_features,
            #[cfg(desktop)]
            set_native_menu_disabled,
            #[cfg(desktop)]
            native_menu_checked,
            #[cfg(desktop)]
            set_native_menu_checked,
            launch::take_pending_open,
            launch::take_pending_rooms,
            system::env::sharing_disabled_by_env,
            system::crash::take_last_panic,
            updates::check_for_update,
            launch::take_pending_cloud_links,
            system::env::webview_version
        ])
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_os::init())
        .setup(move |app| {
            // Before the main window exists, so its first script can already spawn.
            // Shell/host-process capability is desktop-only; Android has no host programs.
            #[cfg(desktop)]
            capabilities.grant(app.handle())?;

            // Panics from here on are kept for the next launch to offer as a report.
            if let Ok(directory) = app.path().app_data_dir() {
                system::crash::install_panic_hook(
                    directory,
                    app.package_info().version.to_string(),
                );
            }


            // The main window is built here rather than from the config alone, so that pages it
            // opens with `window.open` reach the system browser.
            let main = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or("the main window is not configured")?;
            let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &main)?
                .initialization_script(capabilities.init_script())
                .on_new_window(system::opener::open_new_window_externally(
                    app.handle().clone(),
                ))
                .build()?;
            #[cfg(target_os = "linux")]
            pinch::install(&window)?;
            fonts::watch::start(app.handle(), &window);

            launch::queue_open_paths(app.handle(), args::startup_open_paths());

            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                // On macOS the plugin turns `RunEvent::Opened` into this callback, so every
                // link that arrives while the app runs is handled here; the cold-start link
                // arrives before this closure and is drained from `current` below. The
                // `Opened` arm further down keeps handling file URLs.
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    launch::queue_deep_links(&handle, event.urls());
                });
                #[cfg(any(windows, target_os = "linux"))]
                {
                    if let Err(error) = app.deep_link().register_all() {
                        eprintln!("[deep-link] register_all failed: {error}");
                    }
                }
                // Every desktop platform can deliver the launch link before this closure
                // runs, which means before the listener above exists, and the plugin's
                // `deep-link://new-url` emit then reaches nobody:
                //
                // - Windows / Linux: the link is argv, and the plugin parses it in its own
                //   setup (`handle_cli_arguments`).
                // - macOS: AppKit delivers the GetURL event *before* the app's setup. Traced
                //   on a cold `open openpencil://…`: `RunEvent::Opened` at T+0.085 s, this
                //   closure at T+0.342 s, and `on_open_url` never fired.
                //
                // In all three cases the URL survives only in the plugin's `current`, so it
                // is read here. No link can be queued twice: `RunEvent::Opened` is dispatched
                // on the main thread, the same thread this closure runs on, so a link cannot
                // arrive between the registration above and this read — anything later goes
                // to `on_open_url` and is no longer in `current` by the time it is read.
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    launch::queue_deep_links(app.handle(), urls);
                }
            }

            #[cfg(desktop)]
            {
                Ok(install_app_menu(
                    app.handle(),
                    &NativeMenuInputs::default(),
                )?)
            }
            #[cfg(not(desktop))]
            {
                Ok(())
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, event| match event {
            // Desktop-only: the window-close-to-quit handshake exists so the frontend can
            // ask about unsaved documents. Android has no window and no quit button; the
            // back gesture must not be swallowed into a modal that can never resolve.
            #[cfg(desktop)]
            tauri::RunEvent::ExitRequested {
                api, code: None, ..
            } if !_app.webview_windows().is_empty() => {
                api.prevent_exit();
                // The frontend asks about unsaved documents and exits when they agree.
                let _ = _app.emit("menu-event", "quit");
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let paths = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter_map(args::file_association_path)
                    .collect();
                launch::queue_open_paths(_app, paths);
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => show_main_window(_app),
            _ => {}
        });
}
