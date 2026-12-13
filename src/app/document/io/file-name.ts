import filenamify from 'filenamify/browser'

/**
 * How long a name may get, in UTF-16 units. ext4 keeps 255 bytes and a unit takes at most three
 * in UTF-8, so 80 stays under it with room for a ` (2)` or an `@2x.png` added afterwards.
 */
const MAX_FILE_NAME_LENGTH = 80

/**
 * `name` as one file name every desktop system accepts: separators and characters Windows refuses
 * become `_`, and Windows device names such as `CON`, trailing dots, and leading dots, which would
 * hide the file, are dealt with; nothing left is `fallback`.
 */
export function safeFileName(name: string, fallback: string): string {
  const visible = name.replace(/^[.\s]+/, '')
  // A name can come out empty, as one grapheme longer than the limit does.
  const safe = visible && filenamify(visible, { replacement: '_', maxLength: MAX_FILE_NAME_LENGTH })
  return safe || fallback
}

/**
 * The key two file names share when a case-insensitive system, as Windows' and macOS's are by
 * default, takes them for one. Upper case, as NTFS compares, also gives `ς` and `σ` one key.
 */
export function fileNameKey(name: string): string {
  return name.normalize('NFC').toUpperCase()
}
