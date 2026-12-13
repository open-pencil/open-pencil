import { zipSync, type Zippable } from 'fflate'
import { extname } from 'pathe'

import { fileName, fileNameKey, fileNameStem } from '@open-pencil/core/io/file-names'

/**
 * Names zip entries as `bundleExportFiles` does: each a safe single segment, with ` (2)`, ` (3)`,
 * and on added to names already taken, such as two layers both producing "Frame@1x.png". Names
 * come from `fileName`, which leaves room for the suffix, so naming them again here keeps them as
 * they are; it only guards an entry from a name made otherwise.
 */
export function createZipEntryNamer(): (fileName: string) => string {
  // Names are taken whatever their case, so the archive extracts on case-insensitive systems.
  const used = new Set<string>()
  const isUsed = (name: string) => used.has(fileNameKey(name))
  return (entryName) => {
    const ext = splitExtension(entryName)
    const stem = entryName.slice(0, entryName.length - ext.length)
    let name = fileName(stem, { tail: ext, fallback: 'export' })
    if (isUsed(name)) {
      const taken = fileNameStem(stem, { tail: ext, fallback: 'export' })
      let i = 2
      while (isUsed(`${taken} (${i})${ext}`)) i++
      name = `${taken} (${i})${ext}`
    }
    used.add(fileNameKey(name))
    return name
  }
}

/** The longest extension kept apart from the stem; after a dot, anything longer is part of the name. */
const MAX_EXTENSION_LENGTH = 16

function splitExtension(name: string): string {
  const ext = extname(name)
  return ext.length <= MAX_EXTENSION_LENGTH ? ext : ''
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
