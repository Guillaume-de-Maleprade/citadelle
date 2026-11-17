//! Sending untracked files to the Recycle Bin (spec §16.4), through the
//! Windows shell, never `git clean`.

use std::path::Path;

/// Where a discarded untracked file goes: the Recycle Bin in the app
/// ([`recycle`]), a stand-in in tests.
pub type Trash<'a> = dyn Fn(&Path) -> std::io::Result<()> + 'a;

/// Moves `path` to the Recycle Bin with the shell's file operation, undo
/// allowed, with no dialog.
#[cfg(windows)]
pub fn recycle(path: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW,
        SHFileOperationW,
    };

    let absolute = std::path::absolute(path)?;
    // A list of paths, each ended by a NUL, the list ended by one more.
    let mut from: Vec<u16> = absolute.as_os_str().encode_wide().collect();
    from.extend([0, 0]);
    let mut operation = SHFILEOPSTRUCTW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };
    // SAFETY: `from` is double-NUL-terminated and outlives the call; every
    // other pointer is null, which the call accepts.
    let code = unsafe { SHFileOperationW(&mut operation) };
    if code != 0 || operation.fAnyOperationsAborted != 0 {
        return Err(std::io::Error::other(format!(
            "Could not move {} to the Recycle Bin (shell error {code:#x})",
            path.display()
        )));
    }
    Ok(())
}

/// No Recycle Bin off Windows: the file is left alone.
#[cfg(not(windows))]
pub fn recycle(path: &Path) -> std::io::Result<()> {
    Err(std::io::Error::other(format!(
        "No Recycle Bin on this platform for {}",
        path.display()
    )))
}
