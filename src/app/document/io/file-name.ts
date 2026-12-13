import filenamify from 'filenamify/browser'

/** The longest name NTFS, APFS, and ext4 keep, so a name is only shortened where none could hold it. */
const MAX_FILE_NAME_LENGTH = 255

/**
 * `name` as one file name every desktop system accepts: separators and characters Windows refuses
 * become `_`, and Windows device names such as `CON`, trailing dots, and leading dots, which would
 * hide the file, are dealt with; nothing left is `fallback`.
 */
export function safeFileName(name: string, fallback: string): string {
  const visible = name.replace(/^[.\s]+/, '')
  return visible
    ? filenamify(visible, { replacement: '_', maxLength: MAX_FILE_NAME_LENGTH })
    : fallback
}

/** The key two file names share when a case-insensitive system, as Windows' and macOS's are by default, takes them for one. */
export function fileNameKey(name: string): string {
  return name.normalize('NFC').toLowerCase()
}
