import { zipSync, type Zippable } from 'fflate'
import { extname } from 'pathe'

// Layer/page names flow into zip entry keys; flatten them to a single safe
// segment so separators, parent refs (`..`), or control chars can't escape the
// archive or corrupt it.
function sanitizeZipEntryName(name: string): string {
  const withoutControl = Array.from(name)
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 0x20 && code !== 0x7f
    })
    .join('')
  const flat = withoutControl
    .replace(/[/\\<>:"|?*]+/g, '_') // separators and punctuation Windows filenames exclude
    .replace(/\.{2,}/g, '_') // parent-dir refs / repeated dots
    .replace(/^[.\s]+/, '') // leading dots / whitespace
    .trim()
  return flat.length > 0 ? flat : 'export'
}

/**
 * Names zip entries as `bundleExportFiles` does: each a safe single segment, with ` (2)`, ` (3)`,
 * and on added to names already taken, such as two layers both producing "Frame@1x.png".
 */
export function createZipEntryNamer(): (fileName: string) => string {
  // Reserve names without regard to case so archives extract on case-insensitive filesystems.
  const used = new Set<string>()
  const isUsed = (name: string) => used.has(name.toLowerCase())
  return (fileName) => {
    let name = sanitizeZipEntryName(fileName)
    if (isUsed(name)) {
      const tail = extname(name)
      const stem = name.slice(0, name.length - tail.length)
      let i = 2
      while (isUsed(`${stem} (${i})${tail}`)) i++
      name = `${stem} (${i})${tail}`
    }
    used.add(name.toLowerCase())
    return name
  }
}

/** A file to bundle; `text` marks one the export wrote as text, such as SVG, HTML, or Markdown. */
export interface ZipEntryFile {
  bytes: Uint8Array
  fileName: string
  text?: boolean
}

/**
 * Bundles several exported files into a single zip, named by `createZipEntryNamer`. Text is
 * deflated; any other file, such as PNG, JPG, PDF, or `.fig`, is compressed already, so it is
 * stored as it is instead of compressed again for no gain.
 */
export function bundleExportFiles(files: readonly ZipEntryFile[]): Uint8Array {
  const entries: Zippable = {}
  const name = createZipEntryNamer()
  for (const { bytes, fileName, text } of files) {
    entries[name(fileName)] = text ? bytes : [bytes, { level: 0 }]
  }
  return zipSync(entries)
}
