import { zipSync, type Zippable } from 'fflate'
import { parse } from 'pathe'

import { fileNameKey, safeFileName } from '@/app/document/io/file-name'

/**
 * Names zip entries as `bundleExportFiles` does: each a safe single segment, with ` (2)`, ` (3)`,
 * and on added to names already taken, such as two layers both producing "Frame@1x.png". Names
 * are not shortened here: they are built from layer and document names `safeFileName` already
 * shortened, and shortening again would cut what was added, such as the `@2x` of a scale.
 */
export function createZipEntryNamer(): (fileName: string) => string {
  // Names are taken whatever their case, so the archive extracts on case-insensitive systems.
  const used = new Set<string>()
  const isUsed = (name: string) => used.has(fileNameKey(name))
  return (fileName) => {
    let name = safeFileName(fileName, 'export', Number.POSITIVE_INFINITY)
    if (isUsed(name)) {
      const { name: stem, ext } = parse(name)
      let i = 2
      while (isUsed(`${stem} (${i})${ext}`)) i++
      name = `${stem} (${i})${ext}`
    }
    used.add(fileNameKey(name))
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
