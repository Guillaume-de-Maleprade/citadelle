//! Native window geometry belongs to app state, alongside the pane layout.

use std::sync::{Arc, Mutex};

use citadelle_core::{WindowGeometry, load_window_geometry, save_window_geometry};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    let window = app.get_webview_window("main").expect("main window");
    #[cfg(windows)]
    citadelle_git::process::set_launch_context(citadelle_git::process::LaunchContext {
        parent_hwnd: Some(window.hwnd()?.0 as usize),
    })
    .expect("process launch context is initialized once");
    let path = crate::state_path();
    let saved = load_window_geometry(&path);
    if let Some(geometry) = saved {
        // The normal bounds first, so un-maximizing returns to them.
        window.set_size(PhysicalSize::new(geometry.width, geometry.height))?;
        window.set_position(PhysicalPosition::new(geometry.x, geometry.y))?;
        if geometry.maximized {
            window.maximize()?;
        }
    }
    // The last normal bounds, followed while the window is neither maximized
    // nor minimized: a maximized window no longer has them.
    let normal = Arc::new(Mutex::new(saved.or_else(|| bounds(&window))));
    // Save on close, rather than on Moved/Resized: queued startup events
    // must not replace the saved bounds while restoration is in progress.
    let closing = window.clone();
    window.on_window_event(move |event| {
        let minimized = closing.is_minimized().unwrap_or(true);
        let maximized = closing.is_maximized().unwrap_or(false);
        match event {
            WindowEvent::Moved(_) | WindowEvent::Resized(_) if !minimized && !maximized => {
                if let Some(now) = bounds(&closing) {
                    *normal.lock().unwrap() = Some(now);
                }
            }
            WindowEvent::CloseRequested { .. } if !minimized => {
                let kept = *normal.lock().unwrap();
                let geometry = match (maximized, kept) {
                    (true, Some(normal)) => Some(WindowGeometry {
                        maximized: true,
                        ..normal
                    }),
                    _ => bounds(&closing),
                };
                if let Some(geometry) = geometry
                    && let Err(error) = save_window_geometry(&path, &geometry)
                {
                    eprintln!("Could not save window geometry: {error}");
                }
            }
            _ => {}
        }
    });
    Ok(())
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
