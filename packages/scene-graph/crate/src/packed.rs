//! Layers as bytes for a host to take in pieces, much smaller and faster to read than JSON.
//! A [`Packer`] writes whatever serializes, in the shape `serde_json` would give it but for byte
//! strings, which stay bytes, and for numbers JSON has no form for, which stay numbers.
//!
//! Every value is one 32-bit word: a small integer or constant itself, or the position of a
//! number, string, byte string, list, or object in tables each piece adds to, so a value many
//! layers repeat is written once. A layer is a row: what it holds apart from a template, the
//! first layer of its kind.

mod interner;
mod serializer;

use std::collections::HashMap;
use std::fmt;

use rustc_hash::{FxBuildHasher, FxHashMap};
use serde::Serialize;

use interner::{Interner, Mark};
use serializer::{Shapes, Writer};

/// What a word holds, in its top bits; none for the constants below.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
enum Tag {
    /// The number itself.
    Integer = 1,
    Number = 2,
    String = 3,
    Bytes = 4,
    /// A list or an object, by position.
    Value = 5,
    /// Heads the words of a list, with how many follow.
    List = 6,
    /// Heads the words of an object, with its shape: the last of its keys.
    Object = 7,
}

const TAG_SHIFT: u32 = 29;
/// Words hold positions, lengths, and small integers below this.
const LIMIT: u32 = 1 << TAG_SHIFT;

const NULL: u32 = 0;
const FALSE: u32 = 1;
const TRUE: u32 = 2;

/// Why a value could not be packed.
#[derive(Debug)]
pub enum Error {
    /// More values than a word can tell apart.
    TooMany,
    /// A row that is not an object.
    NotAnObject,
    /// A map's key that is not a string or a number.
    Key,
    /// What the value itself said.
    Value(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TooMany => f.write_str("more values than a packed layer can name"),
            Self::NotAnObject => f.write_str("a packed row is not an object"),
            Self::Key => f.write_str("a packed map's key is not a string or a number"),
            Self::Value(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for Error {}

impl serde::ser::Error for Error {
    fn custom<T: fmt::Display>(why: T) -> Self {
        Self::Value(why.to_string())
    }
}

fn word(tag: Tag, payload: usize) -> Result<u32, Error> {
    let payload = u32::try_from(payload).map_err(|_| Error::TooMany)?;
    if payload >= LIMIT {
        return Err(Error::TooMany);
    }
    Ok((tag as u32) << TAG_SHIFT | payload)
}

/// Packs rows, keeping what it wrote so later rows can name it.
#[derive(Default)]
pub struct Packer {
    numbers: Vec<f64>,
    number_at: FxHashMap<u64, u32>,
    strings: Interner<u8>,
    bytes: Interner<u8>,
    /// Lists and objects: a head, then a word for each item or field, each of them written before.
    values: Interner<u32>,
    shapes: Shapes,
    /// Each template's words, by its shape and first field.
    templates: Vec<Box<[u32]>>,
    template_at: HashMap<[u32; 2], u32, FxBuildHasher>,
    /// Each row: its template, how many fields differ, then the position and word of each.
    rows: Vec<u32>,
    /// The words of the lists and objects being written, the innermost last.
    open: Vec<u32>,
    /// The shape so far of the object whose key comes next.
    key_of: Option<u32>,
    sent: Sent,
}

/// How much of each table the pieces taken so far hold.
#[derive(Default)]
struct Sent {
    numbers: usize,
    strings: Mark,
    bytes: Mark,
    values: Mark,
    shapes: usize,
    templates: usize,
}

impl Packer {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Adds an object as the next row.
    ///
    /// # Errors
    /// Where the value is no object, or cannot be packed.
    pub fn row(&mut self, value: &impl Serialize) -> Result<(), Error> {
        self.open.clear();
        self.key_of = None;
        value.serialize(Writer(self))?;
        // The outermost object stays open, as its words make the row.
        let [head, first, ..] = self.open[..] else {
            return Err(Error::NotAnObject);
        };
        if head >> TAG_SHIFT != Tag::Object as u32 {
            return Err(Error::NotAnObject);
        }
        let next = u32::try_from(self.templates.len()).map_err(|_| Error::TooMany)?;
        let template = *self.template_at.entry([head, first]).or_insert_with(|| {
            self.templates.push(self.open.as_slice().into());
            next
        });
        self.rows.push(template);
        let count_at = self.rows.len();
        self.rows.push(0);
        let shared = &self.templates[template as usize];
        for (at, (&own, &shared)) in (0u32..).zip(self.open.iter().zip(shared)).skip(1) {
            if own != shared {
                self.rows.extend([at - 1, own]);
                self.rows[count_at] += 1;
            }
        }
        Ok(())
    }

    /// Takes the rows added since the last piece, with what they name that no piece has yet. A
    /// host reads every piece in order.
    ///
    /// # Errors
    /// Where the piece is too large to measure in 32 bits.
    pub fn take(&mut self) -> Result<Vec<u8>, Error> {
        let (string_lengths, strings) = self.strings.since(&self.sent.strings);
        // A host's strings are UTF-16, which it cuts from all of them decoded at once.
        let string_lengths: Vec<u32> = string_lengths
            .scan(0, |start, length| {
                let text = &strings[*start..*start + length];
                *start += length;
                Some(utf16_length(text))
            })
            .collect();
        let (byte_lengths, bytes) = self.bytes.since(&self.sent.bytes);
        let byte_lengths: Vec<u32> = byte_lengths.map(length).collect::<Result<_, _>>()?;
        let (_, values) = self.values.since(&self.sent.values);
        let shapes = self.shapes.since(self.sent.shapes);
        let templates: Vec<u32> = self.templates[self.sent.templates..].concat();
        let numbers = &self.numbers[self.sent.numbers..];
        let words = [
            &string_lengths[..],
            &byte_lengths,
            shapes,
            values,
            &templates,
            &self.rows,
        ];
        let header = [
            length(self.rows.len())?,
            length(numbers.len())?,
            length(strings.len())?,
            length(string_lengths.len())?,
            length(byte_lengths.len())?,
            length(shapes.len())?,
            length(values.len())?,
            length(templates.len())?,
        ];
        let size = size_of_val(&header)
            + size_of_val(numbers)
            + words.iter().map(|words| size_of_val(*words)).sum::<usize>()
            + strings.len()
            + bytes.len();
        let mut piece = Vec::with_capacity(size);
        piece.extend(header.iter().flat_map(|word| word.to_le_bytes()));
        piece.extend(numbers.iter().flat_map(|number| number.to_le_bytes()));
        for words in words {
            piece.extend(words.iter().flat_map(|word| word.to_le_bytes()));
        }
        piece.extend_from_slice(strings);
        piece.extend_from_slice(bytes);
        self.sent = Sent {
            numbers: self.numbers.len(),
            strings: self.strings.mark(),
            bytes: self.bytes.mark(),
            values: self.values.mark(),
            shapes: self.shapes.len(),
            templates: self.templates.len(),
        };
        self.rows.clear();
        Ok(piece)
    }

    fn number(&mut self, number: f64) -> Result<u32, Error> {
        // Within the limit the conversion is exact for a whole number, which -0 is not.
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "compared with the number it came from"
        )]
        let small = number as u32;
        if small < LIMIT && f64::from(small).to_bits() == number.to_bits() {
            return word(Tag::Integer, small as usize);
        }
        let next = self.numbers.len();
        let at = match self.number_at.entry(number.to_bits()) {
            std::collections::hash_map::Entry::Occupied(found) => *found.get(),
            std::collections::hash_map::Entry::Vacant(free) => {
                self.numbers.push(number);
                *free.insert(length(next)?)
            }
        };
        word(Tag::Number, at as usize)
    }

    fn string(&mut self, text: &str) -> Result<u32, Error> {
        word(Tag::String, self.strings.intern(text.as_bytes()))
    }
}

fn length(length: usize) -> Result<u32, Error> {
    u32::try_from(length).map_err(|_| Error::TooMany)
}

/// How many UTF-16 units some UTF-8 takes: one for each character, and another for each of four
/// bytes.
fn utf16_length(text: &[u8]) -> u32 {
    text.iter()
        .map(|&byte| u32::from(byte & 0xC0 != 0x80) + u32::from(byte >= 0xF0))
        .sum()
}

#[cfg(test)]
mod tests;
