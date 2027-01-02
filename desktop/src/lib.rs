// Tauri deserializes a command's arguments and hands it managed state by value, so a command
// cannot borrow them; plain functions take references.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take their arguments and state by value"
)]

mod agents;
mod capabilities;
mod clipboard;
mod credentials;
mod explicit_sync;
mod files;
mod fonts;
mod host;
mod icons;
mod launch;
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
use fonts::{css_generic_family, family_font_files, font_files, read_font_file};
use launch::args;
use menu::events::handle_menu_event;
use menu::{
    install_app_menu, native_menu_checked, set_native_menu_bar_shown, set_native_menu_checked,
    set_native_menu_disabled, set_native_menu_features, NativeMenuInputs, NativeMenuState,
};
use network::http::{cancel_http_request, proxy_http_request, ProxyHttpRequests};
use std::sync::Mutex;
#[cfg(target_os = "macos")]
use system::window::show_main_window;
use tauri::{Emitter, Manager};

/// A package that runs no host programs finds an MCP server the person runs through its
/// discovery file, so the editor may read it there. Elsewhere it holds the server's own token,
/// which the app keeps from the editor (`host::mcp`).
fn discovery_for_sandbox<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    capabilities: &DesktopCapabilities,
) {
    use tauri_plugin_fs::FsExt;
    if capabilities.host_processes {
        return;
    }
    let paths = [
        app.path()
            .home_dir()
            .ok()
            .map(|home| home.join("Library/Application Support/OpenPencil/mcp.json")),
        app.path()
            .local_data_dir()
            .ok()
            .map(|dir| dir.join("OpenPencil/mcp.json")),
        app.path()
            .runtime_dir()
            .ok()
            .map(|dir| dir.join("openpencil/mcp.json")),
        app.path()
            .home_dir()
            .ok()
            .map(|home| home.join(".openpencil/mcp.json")),
    ];
    for path in paths.into_iter().flatten() {
        let _ = app.fs_scope().allow_file(path);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
#[expect(
    clippy::expect_used,
    reason = "the app cannot start without its Tauri runtime"
)]
#[expect(
    clippy::too_many_lines,
    reason = "one list of the app's plugins, state, commands, and event handlers"
)]
pub fn run() {
    // Before anything starts GTK or EGL, which read the variable once: WebKitGTK before 2.54.2
    // crashes on Wayland with NVIDIA otherwise (`explicit_sync`).
    #[cfg(target_os = "linux")]
    explicit_sync::disable_nvidia_explicit_sync();

    let capabilities = DesktopCapabilities::from_env();
    // Both only help find host programs; a sandbox that cannot run them has no use for
    // the login shell `fix_path_env` starts.
    if capabilities.host_processes {
        let _ = fix_path_env::fix();
        agents::path::augment_process_path();
    }

    let mut builder = tauri::Builder::default();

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
            launch::queue_deep_links(app, &args::deep_links_from_args(&args));
            launch::queue_open_paths(
                app,
                args::open_paths_from_args(args, std::path::Path::new(&cwd)),
            );
        }));
    }

    builder = builder.plugin(tauri_plugin_deep_link::init());

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .on_web_content_process_terminate(system::window::reload_after_page_process_ended);
    }

    builder
        .manage(capabilities)
        .manage(launch::PendingOpen::default())
        .manage(launch::reopen::OpenDocuments::default())
        .manage(ProxyHttpRequests::default())
        .manage(network::oauth::ChatGPTOAuthLoopback::default())
        .manage(launch::PendingRooms::default())
        .manage(NativeMenuState(Mutex::new(NativeMenuInputs::default())))
        .manage(launch::PendingCloudLinks::default())
        .manage(host::HostProcesses::default())
        .manage(files::grants::FileGrants::default())
        .manage(host::permission::Permissions::default())
        // A reload starts the editor afresh: the programs the old page started go with it.
        .on_page_load(|webview, payload| {
            if webview.label() == "main"
                && payload.event() == tauri::webview::PageLoadEvent::Started
            {
                let app = webview.app_handle();
                app.state::<host::HostProcesses>().stop_all(app, true);
            }
        })
        .invoke_handler(tauri::generate_handler![
            agents::lookup::agent_lookup,
            agents::lookup::agent_workspace,
            host::host_start,
            host::host_write,
            host::host_kill,
            host::mcp_tokens,
            host::directories::mcp_trust_directories,
            host::permission::permission_questions,
            host::permission::permission_answer,
            files::clipboard::clipboard_image_files,
            files::clipboard::read_clipboard_image_file,
            clipboard::sketch_clipboard_layers,
            files::fig::compress_fig_canvas,
            files::grants::allow_save_partial,
            files::grants::read_document_asset,
            #[cfg(feature = "native-test")]
            files::grants::native_test_allow_file,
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
            system::windows::open_updater_window,
            #[cfg(windows)]
            system::snap_layouts::set_maximize_button_bounds,
            #[cfg(feature = "native-test")]
            system::opener::take_native_test_opened_urls,
            launch::paths::path_matches_suffix,
            font_files,
            family_font_files,
            css_generic_family,
            read_font_file,
            icons::sf_symbols_catalogue,
            icons::sf_symbols_render,
            proxy_http_request,
            cancel_http_request,
            files::recent::check_recent_files,
            files::recent::set_recent_files,
            set_native_menu_features,
            set_native_menu_bar_shown,
            system::accent::system_accent_color,
            system::memory::memory_pressure,
            system::frame::set_compact_window_frame,
            #[cfg(target_os = "linux")]
            system::frame::layout::window_button_layout,
            #[cfg(target_os = "linux")]
            system::frame::buttons::window_button_theme,
            set_native_menu_disabled,
            native_menu_checked,
            set_native_menu_checked,
            launch::take_pending_open,
            launch::reopen::remember_open_documents,
            launch::reopen::finish_pending_opens,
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
        .on_menu_event(|app, event| {
            handle_menu_event(app, event.id().0.as_str());
        })
        .setup(move |app| {
            // Before the grants are kept, so the next launch, which may run the server itself,
            // does not give the editor the discovery file.
            discovery_for_sandbox(app.handle(), &capabilities);
            // Before the main window exists, so the files it reopens are reachable.
            files::grants::restore(app.handle());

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
            let builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &main)?
                .initialization_script(capabilities.init_script())
                .on_new_window(system::opener::open_new_window_externally(
                    app.handle().clone(),
                ));
            // On macOS the tab bar is the title bar: the page runs under it and the traffic
            // lights sit centred in the bar's 38 px row (`src/app/shell/title-bar`). The y
            // is not their top or centre: tao makes AppKit's title-bar container 14 + y tall and
            // the buttons stay about 9 pt above its bottom, so their centre lands near y - 2.25.
            #[cfg(target_os = "macos")]
            let builder = builder
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(tauri::LogicalPosition::new(14.0, 21.0));
            // On Windows it is too, ending in the page's own window buttons. On Linux it is by
            // choice, with GTK still drawing the frame (`system::frame`); the window opens hidden
            // until its title bar is swapped, which GTK does only before it shows.
            #[cfg(windows)]
            let builder = builder.decorations(false);
            #[cfg(target_os = "linux")]
            let compact_frame = app
                .path()
                .app_data_dir()
                .is_ok_and(|directory| system::frame::remembered_compact(&directory));
            #[cfg(target_os = "linux")]
            let builder = builder.visible(!compact_frame);
            let window = builder.build()?;
            #[cfg(target_os = "macos")]
            system::zoom::install();
            #[cfg(target_os = "macos")]
            system::refresh_rate::install(&window)?;
            #[cfg(target_os = "macos")]
            system::occlusion::install(&window)?;
            system::accent::watch(app.handle());
            system::memory::watch(app.handle());
            #[cfg(windows)]
            system::memory::follow_window(&window);
            #[cfg(target_os = "linux")]
            system::frame::layout::watch(app.handle());
            #[cfg(target_os = "linux")]
            system::frame::buttons::watch(app.handle(), &window.gtk_window()?);
            #[cfg(target_os = "linux")]
            if compact_frame {
                system::frame::apply(&window.gtk_window()?, true);
                window.show()?;
            }
            #[cfg(windows)]
            app.manage(system::snap_layouts::SnapLayouts::default());
            #[cfg(target_os = "linux")]
            pinch::install(&window)?;
            #[cfg(target_os = "linux")]
            system::frame::corners::install(&window)?;
            fonts::watch::start(app.handle(), &window);

            launch::queue_open_paths(app.handle(), args::startup_open_paths());

            use tauri_plugin_deep_link::DeepLinkExt;
            // On macOS the plugin turns `RunEvent::Opened` into this callback, so every
            // link that arrives while the app runs is handled here; the cold-start link
            // arrives before this closure and is drained from `current` below. The
            // `Opened` arm further down keeps handling file URLs.
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                launch::queue_deep_links(&handle, &event.urls());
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
                launch::queue_deep_links(app.handle(), &urls);
            }

            Ok(install_app_menu(
                app.handle(),
                &NativeMenuInputs::default(),
            )?)
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, event| match event {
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
                    .filter_map(|path| args::file_association_path(&path))
                    .collect();
                launch::queue_open_paths(_app, paths);
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => show_main_window(_app),
            tauri::RunEvent::Exit => _app.state::<host::HostProcesses>().stop_all(_app, false),
            _ => {}
        });
}
