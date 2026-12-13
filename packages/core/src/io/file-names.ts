import filenamify from 'filenamify/browser'

/** The longest file name ext4 keeps, in UTF-8 bytes; NTFS and APFS keep at least as long. */
const MAX_FILE_NAME_BYTES = 255

/** Room a name keeps for the ` (99999)` a caller may add to tell it from one already taken. */
const DUPLICATE_SUFFIX_BYTES = 8

/** Dots and spaces a name starts with, which would hide the file or climb out of its folder. */
const LEADING_DOTS = /^[.\s]+/

/** Dots and spaces a name ends with, which Windows drops. */
const TRAILING_DOTS = /[.\s]+$/

const encoder = new TextEncoder()

/** Grapheme boundaries are the same in every locale, so the root locale's are used. */
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' })

/** How `fileNameStem` and `fileName` name a file. */
export interface FileNameOptions {
  /** What the caller puts after the stem, such as `@2x.png` or `.tokens.json`, which it leaves room for. */
  tail?: string
  /** The stem when nothing of `name` is left, as for a name of only dots. */
  fallback?: string
  /** What takes the place of each character a file name cannot hold. */
  replacement?: string
  /** Whether to shorten the name to fit in 255 bytes; off for a name never written to disk. */
  shorten?: boolean
}

/**
 * `name` as the stem of a file name every desktop system accepts. Separators and characters
 * Windows refuses become `replacement`, Windows device names such as `CON` get it added, leading
 * dots, which would hide the file, and trailing dots, which Windows drops, go. The stem is then
 * shortened, whole graphemes at a time, so that it, `tail`, and a ` (2)` fit in 255 UTF-8 bytes.
 */
export function fileNameStem(name: string, options: FileNameOptions = {}): string {
  const { tail = '', fallback = 'Untitled', replacement = '_', shorten = true } = options
  // filenamify shortens by UTF-16 length and keeps whatever follows the last dot whole, so it
  // only replaces characters here and the stem is shortened by bytes below.
  // filenamify names an empty text, or one of only dots, after `replacement`, so those are left
  // empty for the fallback.
  const clean = (text: string) => {
    const visible = text.replace(LEADING_DOTS, '')
    if (!visible) return ''
    return filenamify(visible, { replacement, maxLength: Number.POSITIVE_INFINITY })
      .replace(LEADING_DOTS, '')
      .replace(TRAILING_DOTS, '')
  }
  if (!shorten) return clean(name) || fallback
  const budget = MAX_FILE_NAME_BYTES - byteLength(tail) - DUPLICATE_SUFFIX_BYTES
  // Cleaning again catches what shortening exposes, such as a device name; it adds at most
  // `replacement`, which the duplicate suffix's room covers.
  const stem = clean(truncateToBytes(clean(name), budget - byteLength(replacement)))
  return stem || fallback
}

/** `name` as a whole file name, `fileNameStem` followed by `tail`. */
export function fileName(name: string, options: FileNameOptions = {}): string {
  return fileNameStem(name, options) + (options.tail ?? '')
}

/** Whether `name` is short enough for every desktop file system: 255 UTF-8 bytes. */
export function fileNameFits(name: string): boolean {
  return byteLength(name) <= MAX_FILE_NAME_BYTES
}

/**
 * The key two file names share when a case-insensitive system, as Windows' and macOS's are by
 * default, takes them for one: decomposed and case-folded, as APFS compares. JavaScript has no
 * case folding; lower, upper, then lower again joins what it joins, such as `ß`, `ẞ`, and `ss`,
 * `ς` and `σ`, or `İ` and `i̇`.
 */
export function fileNameKey(name: string): string {
  return name.normalize('NFD').toLowerCase().toUpperCase().toLowerCase().normalize('NFD')
}

function byteLength(text: string): number {
  return encoder.encode(text).byteLength
}

/** The longest start of `text` that fits in `bytes` UTF-8 bytes without splitting a grapheme. */
function truncateToBytes(text: string, bytes: number): string {
  if (byteLength(text) <= bytes) return text
  let kept = ''
  let used = 0
  for (const { segment } of graphemes.segment(text)) {
    used += byteLength(segment)
    if (used > bytes) break
    kept += segment
  }
  return kept
}
