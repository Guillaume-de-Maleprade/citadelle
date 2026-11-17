//! Native window geometry belongs to app state, alongside the pane layout.

use citadelle_core::{WindowGeometry, load_window_geometry, save_window_geometry};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WindowEvent};

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let window = app.get_webview_window("main").expect("main window");
    #[cfg(windows)]
    citadelle_git::process::set_launch_context(citadelle_git::process::LaunchContext {
        parent_hwnd: Some(window.hwnd()?.0 as usize),
    })
    .expect("process launch context is initialized once");
    let path = crate::state_path();
    if let Some(geometry) = load_window_geometry(&path) {
        window.set_size(PhysicalSize::new(geometry.width, geometry.height))?;
        window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
    }
    // Save on close, rather than on Moved/Resized: queued startup events
    // must not replace the saved bounds while restoration is in progress.
    let closing = window.clone();
    window.on_window_event(move |event| {
        if !matches!(event, WindowEvent::CloseRequested { .. })
            || closing.is_minimized().unwrap_or(true)
        {
            return;
        }
        if let (Ok(position), Ok(size)) = (closing.outer_position(), closing.inner_size()) {
            let geometry = WindowGeometry {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            };
            if let Err(error) = save_window_geometry(&path, &geometry) {
                eprintln!("Could not save window geometry: {error}");
            }
        }
    });
    Ok(())
}
