//! The native windows: the main window and the Settings window (spec §27).
//! Their geometry belongs to app state, alongside the pane layout.

use std::sync::{Arc, Mutex};

use citadelle_core::{AppWindow, WindowGeometry, load_window_geometry, save_window_geometry};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

/// The window labels; twin of `AppWindowKind` in `app/src/app/app-window.ts`.
const MAIN_LABEL: &str = "main";
const SETTINGS_LABEL: &str = "settings";
/// Sent to the Settings window each time it is shown, so it puts focus on its section list.
const SETTINGS_SHOWN_EVENT: &str = "settings-shown";
/// Sent to the main window by the Settings window's Open actions list.
const SHOW_ACTIONS_LIST_EVENT: &str = "show-actions-list";
/// Sent to the main window by the Settings window's Check for updates.
const SHOW_UPDATE_CHECK_EVENT: &str = "show-update-check";
/// Sent to the other window with the layout one window saved.
const LAYOUT_CHANGED_EVENT: &str = "layout-changed";
/// Tells the frontend which window it runs in, before it bootstraps; read in `app/src/main.ts`.
const SETTINGS_SCRIPT: &str = "window.__CITADELLE_WINDOW__ = 'settings';";

/// The Settings window once created: hidden rather than closed, so it keeps
/// its section until the app closes.
#[derive(Default)]
pub struct SettingsWindow(Mutex<Option<Tracked>>);

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let window = app.get_webview_window(MAIN_LABEL).expect("main window");
    #[cfg(windows)]
    citadelle_git::process::set_launch_context(citadelle_git::process::LaunchContext {
        parent_hwnd: Some(window.hwnd()?.0 as usize),
    })
    .expect("process launch context is initialized once");
    let main = Tracked::start(window.clone(), AppWindow::Main)?;
    let handle = app.handle().clone();
    // Save on close, rather than on Moved/Resized: queued startup events
    // must not replace the saved bounds while restoration is in progress.
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { .. } = event {
            main.save();
            // The Settings window only hides on close; it must not keep the app alive.
            if let Some(settings) = handle.state::<SettingsWindow>().0.lock().unwrap().take() {
                if settings.window.is_visible().unwrap_or(false) {
                    settings.save();
                }
                let _ = settings.window.destroy();
            }
        }
    });
    Ok(())
}

/// Ctrl+, and the gear: shows the Settings window, creating it the first
/// time, and brings it forward. Async: creating a window from a sync
/// command deadlocks on Windows.
#[tauri::command]
pub async fn open_settings_window(
    app: AppHandle,
    settings: State<'_, SettingsWindow>,
) -> Result<(), String> {
    let window = {
        let mut slot = settings.0.lock().unwrap();
        match slot.as_ref() {
            Some(tracked) => tracked.window.clone(),
            None => {
                let tracked = create_settings(&app).map_err(|error| error.to_string())?;
                let window = tracked.window.clone();
                *slot = Some(tracked);
                window
            }
        }
    };
    let shown = window
        .unminimize()
        .and_then(|()| window.show())
        .and_then(|()| window.set_focus());
    shown.map_err(|error| error.to_string())?;
    let _ = app.emit_to(SETTINGS_LABEL, SETTINGS_SHOWN_EVENT, ());
    Ok(())
}

/// Settings' Open actions list from the Settings window: hides it, since an
/// owned window always sits above the main window and would cover the
/// list, then brings the main window forward and opens the Actions list there.
#[tauri::command]
pub fn show_actions_list(app: AppHandle) -> Result<(), String> {
    hand_to_main(&app, SHOW_ACTIONS_LIST_EVENT)
}

/// Settings' Check for updates: like Open actions list, the check runs in
/// the main window, which shows the update prompt or the result.
#[tauri::command]
pub fn show_update_check(app: AppHandle) -> Result<(), String> {
    hand_to_main(&app, SHOW_UPDATE_CHECK_EVENT)
}

/// Hides Settings, brings the main window forward and sends it `event`.
fn hand_to_main(app: &AppHandle, event: &str) -> Result<(), String> {
    if let Some(settings) = app.get_webview_window(SETTINGS_LABEL) {
        let _ = settings.close();
    }
    let main = main_window(app)?;
    let _ = main.unminimize();
    main.set_focus().map_err(|error| error.to_string())?;
    app.emit_to(MAIN_LABEL, event, ())
        .map_err(|error| error.to_string())
}

/// Opens the main window's developer tools, from either window: Settings'
/// Inspect interface, to find the parts and values a CSS snippet targets.
/// Enabled in release builds by the `devtools` feature.
#[tauri::command]
pub fn open_devtools(app: AppHandle) -> Result<(), String> {
    main_window(&app)?.open_devtools();
    Ok(())
}

/// Hands a layout `from` saved to the other window: the Diff view picked in
/// Settings applies to the main window at once, and Toggle diff view in the
/// main window shows in Settings.
pub fn share_layout(app: &AppHandle, from: &WebviewWindow, layout: &citadelle_core::Layout) {
    let other = if from.label() == MAIN_LABEL {
        SETTINGS_LABEL
    } else {
        MAIN_LABEL
    };
    if app.get_webview_window(other).is_some() {
        let _ = app.emit_to(other, LAYOUT_CHANGED_EVENT, layout);
    }
}

fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(MAIN_LABEL)
        .ok_or_else(|| "The main window is gone".to_owned())
}

/// The Settings window, owned by the main window: above it but not above
/// other apps, hidden while it is minimized, no taskbar entry. Its close
/// only hides it.
fn create_settings(app: &AppHandle) -> tauri::Result<Tracked> {
    let main = app
        .get_webview_window(MAIN_LABEL)
        .ok_or(tauri::Error::WindowNotFound)?;
    let window =
        WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("index.html".into()))
            .title("Settings")
            .inner_size(720.0, 560.0)
            .min_inner_size(600.0, 420.0)
            .center()
            .decorations(false)
            .skip_taskbar(true)
            .visible(false)
            .parent(&main)?
            .initialization_script(SETTINGS_SCRIPT)
            .build()?;
    let tracked = Tracked::start(window.clone(), AppWindow::Settings)?;
    let closing = tracked.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            closing.save();
            let _ = closing.window.hide();
        }
    });
    Ok(tracked)
}

/// A window whose geometry is restored from app state and saved back.
#[derive(Clone)]
struct Tracked {
    window: WebviewWindow,
    which: AppWindow,
    /// The last normal bounds, followed while the window is neither
    /// maximized nor minimized: a maximized window no longer has them.
    normal: Arc<Mutex<Option<WindowGeometry>>>,
}

impl Tracked {
    /// Restores the saved geometry and starts following the normal bounds.
    fn start(window: WebviewWindow, which: AppWindow) -> tauri::Result<Self> {
        let saved = load_window_geometry(&crate::state_path(), which);
        if let Some(geometry) = saved {
            // The normal bounds first, so un-maximizing returns to them.
            window.set_size(PhysicalSize::new(geometry.width, geometry.height))?;
            window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
            if geometry.maximized {
                window.maximize()?;
            }
        }
        let tracked = Tracked {
            normal: Arc::new(Mutex::new(saved.or_else(|| bounds(&window)))),
            window,
            which,
        };
        let following = tracked.clone();
        tracked.window.on_window_event(move |event| {
            if let WindowEvent::Moved(_) | WindowEvent::Resized(_) = event {
                let window = &following.window;
                let minimized = window.is_minimized().unwrap_or(true);
                let maximized = window.is_maximized().unwrap_or(false);
                if !minimized
                    && !maximized
                    && let Some(now) = bounds(window)
                {
                    *following.normal.lock().unwrap() = Some(now);
                }
            }
        });
        Ok(tracked)
    }

    /// Saves the geometry now; a minimized window keeps the saved one.
    fn save(&self) {
        if self.window.is_minimized().unwrap_or(true) {
            return;
        }
        let kept = *self.normal.lock().unwrap();
        let geometry = match (self.window.is_maximized().unwrap_or(false), kept) {
            (true, Some(normal)) => Some(WindowGeometry {
                maximized: true,
                ..normal
            }),
            _ => bounds(&self.window),
        };
        if let Some(geometry) = geometry
            && let Err(error) = save_window_geometry(&crate::state_path(), self.which, &geometry)
        {
            log::warn!("Could not save window geometry: {error}");
        }
    }
}

/// The window's outer position and inner size now.
fn bounds(window: &WebviewWindow) -> Option<WindowGeometry> {
    let (position, size) = (window.outer_position().ok()?, window.inner_size().ok()?);
    Some(WindowGeometry {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        maximized: false,
    })
}
