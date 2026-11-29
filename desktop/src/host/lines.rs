/// The longest line a program may send, past which what it wrote is dropped: a program that
/// never ends a line must not hold the app's memory. The largest records carry images and files
/// in Base64, in a prompt or a tool's answer, so the limit is the largest file the editor takes
/// in (`MAX_REMOTE_FILE_BYTES` in `packages/core/src/io/remote/file.ts`).
pub const MAX_LINE_BYTES: usize = 256 * 1024 * 1024;
/// The room kept for the next line once one ends. Most messages are far smaller; a rare large one,
/// such as an image a tool returned, gives its memory back rather than holding it for the
/// program's life, twice over with a buffer each way.
const KEPT_CAPACITY: usize = 1024 * 1024;

/// Bytes cut into the lines JSON-lines protocols send, each without its `\n`. A line split across
/// reads waits for its end.
#[derive(Default)]
pub struct Lines {
    partial: Vec<u8>,
    /// Whether the line being read ran past `MAX_LINE_BYTES`, so its rest is dropped too.
    overflowed: bool,
}

/// What a read gave: the whole lines, and whether a line too long was dropped.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Read {
    pub lines: Vec<String>,
    pub dropped: bool,
}

impl Lines {
    pub fn push(&mut self, bytes: &[u8]) -> Read {
        let mut read = Read::default();
        let mut start = 0;
        // Only the new bytes are searched, so a long line sent in small reads is scanned once.
        for (index, byte) in bytes.iter().enumerate() {
            if *byte != b'\n' {
                continue;
            }
            let piece = &bytes[start..index];
            if self.overflowed {
                self.overflowed = false;
            } else if self.partial.len() + piece.len() > MAX_LINE_BYTES {
                read.dropped = true;
            } else {
                self.partial.extend_from_slice(piece);
                read.lines
                    .push(String::from_utf8_lossy(&self.partial).into_owned());
            }
            self.reset();
            start = index + 1;
        }
        let rest = &bytes[start..];
        if !self.overflowed {
            if self.partial.len() + rest.len() > MAX_LINE_BYTES {
                self.reset();
                self.overflowed = true;
                read.dropped = true;
            } else {
                self.partial.extend_from_slice(rest);
            }
        }
        read
    }

    fn reset(&mut self) {
        self.partial.clear();
        self.partial.shrink_to(KEPT_CAPACITY);
    }
}

/// Bytes passed on as text as they come, for programs that write no lines, such as a login
/// that prompts without ending the line. A character cut between two reads waits for its end;
/// bytes that cannot be one read as U+FFFD at once.
#[derive(Default)]
pub struct Text {
    cut: Vec<u8>,
}

impl Text {
    pub fn push(&mut self, read: &[u8]) -> String {
        let mut bytes = std::mem::take(&mut self.cut);
        bytes.extend_from_slice(read);
        let mut text = String::new();
        let mut rest = bytes.as_slice();
        loop {
            match std::str::from_utf8(rest) {
                Ok(valid) => {
                    text.push_str(valid);
                    break;
                }
                Err(error) => {
                    let (valid, after) = rest.split_at(error.valid_up_to());
                    text.push_str(std::str::from_utf8(valid).unwrap_or_default());
                    match error.error_len() {
                        Some(invalid) => {
                            text.push(char::REPLACEMENT_CHARACTER);
                            rest = &after[invalid..];
                        }
                        // The bytes end partway through a character.
                        None => {
                            self.cut = after.to_vec();
                            break;
                        }
                    }
                }
            }
        }
        text
    }

    /// What is left once the stream ended: a character it never finished.
    pub fn finish(&mut self) -> String {
        String::from_utf8_lossy(&std::mem::take(&mut self.cut)).into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_a_line_until_it_ends() {
        let mut lines = Lines::default();
        assert!(lines.push(b"{\"a\":").lines.is_empty());
        assert_eq!(
            lines.push(b"1}\n{\"b\":2}\n{\"c\"").lines,
            ["{\"a\":1}", "{\"b\":2}"]
        );
        assert_eq!(lines.push(b":3}\n").lines, ["{\"c\":3}"]);
        assert_eq!(lines.push("é\n".as_bytes()).lines, ["é"]);
    }

    #[test]
    fn drops_a_line_past_the_limit_and_reads_on() {
        let mut lines = Lines::default();
        let chunk = vec![b'x'; MAX_LINE_BYTES / 2 + 1];
        assert!(!lines.push(&chunk).dropped);
        assert!(lines.push(&chunk).dropped);
        // The rest of the long line is dropped, and the next line reads whole.
        let read = lines.push(b"tail\n{\"ok\":1}\n");
        assert_eq!(read.lines, ["{\"ok\":1}"]);
        assert!(!read.dropped);
        assert!(lines.partial.capacity() <= KEPT_CAPACITY);
    }

    #[test]
    fn keeps_a_character_cut_between_reads() {
        let mut text = Text::default();
        let bytes = "Code: é€😀".as_bytes();
        let mut read = String::new();
        for byte in bytes {
            read.push_str(&text.push(&[*byte]));
        }
        assert_eq!(read, "Code: é€😀");
        assert_eq!(text.push(b"ok"), "ok");
    }

    #[test]
    fn marks_bytes_no_character_starts_with_at_once() {
        let mut text = Text::default();
        assert_eq!(text.push(b"a\xC0"), "a\u{FFFD}");
        assert_eq!(text.push(b"\xE2\x82"), "");
        assert_eq!(text.finish(), "\u{FFFD}");
        assert_eq!(text.finish(), "");
    }

    #[test]
    fn gives_back_the_room_a_long_line_took() {
        let mut lines = Lines::default();
        let mut long = vec![b'x'; KEPT_CAPACITY * 4];
        lines.push(&long);
        long.truncate(1);
        long.push(b'\n');
        assert_eq!(lines.push(&long).lines.len(), 1);
        assert!(lines.partial.capacity() <= KEPT_CAPACITY);
    }
}
