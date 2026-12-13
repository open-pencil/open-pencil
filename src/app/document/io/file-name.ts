import filenamify from 'filenamify/browser'

/**
 * How long a name may get, in UTF-16 units. ext4 keeps 255 bytes and a unit takes at most three
 * in UTF-8, so 80 stays under it with room for a ` (2)` or an `@2x.png` added afterwards.
 */
const MAX_FILE_NAME_LENGTH = 80

/** Dots and spaces a name starts with, which would hide the file. */
const LEADING_DOTS = /^[.\s]+/

/**
 * `name` as one file name every desktop system accepts: separators and characters Windows refuses
 * become `_`, and Windows device names such as `CON`, trailing dots, and leading dots, which would
 * hide the file, are dealt with; nothing left is `fallback`. A name longer than `maxLength` is
 * shortened, so a name built from one already shortened, such as `Frame@2x.png`, passes
 * `Number.POSITIVE_INFINITY` to keep what was added.
 */
export function safeFileName(
  name: string,
  fallback: string,
  maxLength = MAX_FILE_NAME_LENGTH
): string {
  // Leading dots go again after shortening, which can leave a name that starts with its extension.
  const safe = filenamify(name.replace(LEADING_DOTS, '') || fallback, {
    replacement: '_',
    maxLength
  })
  return safe.replace(LEADING_DOTS, '') || fallback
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
