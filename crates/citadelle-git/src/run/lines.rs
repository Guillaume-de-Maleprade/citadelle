//! A run's output as the Run log shows it (spec §9.4): plain lines, ANSI
//! colour codes removed.

/// Splits a pipe's bytes into clean lines as they arrive.
#[derive(Debug, Default)]
pub(crate) struct Lines {
    pending: Vec<u8>,
}

impl Lines {
    /// The lines `chunk` completes.
    pub(crate) fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.pending.extend_from_slice(chunk);
        let mut lines = Vec::new();
        while let Some(end) = self.pending.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = self.pending.drain(..=end).collect();
            lines.push(clean(&line[..end]));
        }
        lines
    }

    /// The last line, when the output didn't end with a newline.
    pub(crate) fn finish(&mut self) -> Option<String> {
        let rest = std::mem::take(&mut self.pending);
        (!rest.is_empty()).then(|| clean(&rest))
    }
}

/// One line without its `\r` ending, without ANSI escape sequences, and with
/// only what follows a carriage return inside it (what a terminal would show).
fn clean(line: &[u8]) -> String {
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    let line = match line.iter().rposition(|&b| b == b'\r') {
        Some(at) => &line[at + 1..],
        None => line,
    };
    strip_ansi(&String::from_utf8_lossy(line))
}

/// `text` without ANSI escape sequences (CSI `ESC [ … final` and two-byte `ESC x`).
fn strip_ansi(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\x1b' {
            plain.push(c);
            continue;
        }
        if chars.next_if_eq(&'[').is_some() {
            // Parameters and intermediates, then one final byte in @..~.
            for c in chars.by_ref() {
                if ('@'..='~').contains(&c) {
                    break;
                }
            }
        } else {
            chars.next();
        }
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feed(chunks: &[&[u8]]) -> Vec<String> {
        let mut splitter = Lines::default();
        let mut lines = Vec::new();
        for chunk in chunks {
            lines.extend(splitter.push(chunk));
        }
        lines.extend(splitter.finish());
        lines
    }

    #[test]
    fn splits_on_newlines_and_drops_crlf_endings() {
        assert_eq!(feed(&[b"one\r\ntwo\nthree"]), ["one", "two", "three"]);
    }

    #[test]
    fn joins_a_line_split_across_chunks() {
        assert_eq!(feed(&[b"hel", b"lo\nwor", b"ld\n"]), ["hello", "world"]);
    }

    #[test]
    fn removes_ansi_colour_codes() {
        assert_eq!(
            feed(&[b"\x1b[31merror\x1b[0m: \x1b[1;32mok\x1b[m\n"]),
            ["error: ok"]
        );
    }

    #[test]
    fn a_carriage_return_inside_a_line_keeps_what_was_written_last() {
        assert_eq!(
            feed(&[b"Receiving 10%\rReceiving 100%, done.\n"]),
            ["Receiving 100%, done."]
        );
    }

    #[test]
    fn keeps_non_ascii_and_replaces_invalid_bytes() {
        assert_eq!(feed(&[b"caf\xc3\xa9 \xff\n"]), ["café \u{fffd}"]);
    }

    #[test]
    fn a_trailing_newline_gives_no_empty_last_line() {
        assert_eq!(feed(&[b"done\n"]), ["done"]);
        assert!(feed(&[b""]).is_empty());
    }
}
