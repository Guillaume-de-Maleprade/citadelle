//! The OS regional format (spec §14): the WebView only knows the display
//! language, so the window asks Windows which locale and clock the user
//! picked for dates and times.

use serde::Serialize;

/// The user's regional format; `None` fields fall back to the WebView's.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateLocale {
    /// A BCP 47 tag such as `fr-FR`.
    pub locale: Option<String>,
    /// True when the OS short time format uses a 12-hour clock.
    pub hour12: Option<bool>,
}

/// True when a Windows time format picture, such as `h:mm tt` or `HH:mm`,
/// shows a 12-hour clock (`h`); `H` is the 24-hour one.
#[cfg(any(windows, test))]
pub fn is_12_hour(picture: &str) -> bool {
    // Quoted text is literal, not a format letter.
    picture
        .split('\'')
        .step_by(2)
        .any(|part| part.contains('h'))
}

#[cfg(windows)]
pub fn date_locale() -> DateLocale {
    use windows_sys::Win32::Globalization::{
        GetLocaleInfoEx, GetUserDefaultLocaleName, LOCALE_SSHORTTIME,
    };

    let mut name = [0u16; 85];
    // SAFETY: the buffer length is passed alongside it.
    let length = unsafe { GetUserDefaultLocaleName(name.as_mut_ptr(), name.len() as i32) };
    let locale = (length > 1).then(|| String::from_utf16_lossy(&name[..length as usize - 1]));

    let mut picture = [0u16; 80];
    // SAFETY: a null locale name means the user default; the buffer length
    // is passed alongside it.
    let length = unsafe {
        GetLocaleInfoEx(
            std::ptr::null(),
            LOCALE_SSHORTTIME,
            picture.as_mut_ptr(),
            picture.len() as i32,
        )
    };
    let hour12 = (length > 1)
        .then(|| is_12_hour(&String::from_utf16_lossy(&picture[..length as usize - 1])));
    DateLocale { locale, hour12 }
}

#[cfg(not(windows))]
pub fn date_locale() -> DateLocale {
    DateLocale::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_clock_from_the_time_picture() {
        assert!(is_12_hour("h:mm tt"));
        assert!(is_12_hour("hh:mm"));
        assert!(!is_12_hour("HH:mm"));
        assert!(!is_12_hour("H'h'mm"));
    }
}
