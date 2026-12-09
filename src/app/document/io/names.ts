import { basename, dirname, join } from 'pathe'
import { filename } from 'pathe/utils'

import { DOCUMENT_EXTENSIONS, documentKindOfFile } from '@open-pencil/core/io'
import type { DocumentKind } from '@open-pencil/scene-graph'

/**
 * Whether a file is a Figma archive: a design's `.fig`, a FigJam board's `.jam`, or a Slides
 * `.deck`. Pixel art's `.aseprite` is a document's own file too, but not an archive.
 */
export function isFigArchiveName(name: string): boolean {
  const kind = documentKindOfFile(name)
  return kind !== undefined && kind !== 'pixel'
}

/** Formats a document saves back to as it was opened from: Figma's archives and Aseprite's sprites. */
const NATIVE_SOURCE_FORMATS = new Set(['fig', 'aseprite'])

/** Whether a document read as this format saves back to its file, rather than to a new `.fig`. */
export function savesToSource(sourceFormat: string): boolean {
  return NATIVE_SOURCE_FORMATS.has(sourceFormat)
}

/**
 * The file name a document of this kind saves under: `.fig` for a design, `.jam` for a board,
 * `.deck` for slides, `.aseprite` for pixel art.
 */
export function documentFileName(name: string, kind: DocumentKind): string {
  return `${name}.${DOCUMENT_EXTENSIONS[kind]}`
}

/** The same path with the extension a document of this kind saves under, for `notes.pen` → `notes.fig`. */
export function documentPathFor(path: string, kind: DocumentKind): string {
  return join(dirname(path), documentFileName(filename(path) || 'Untitled', kind))
}

export function documentNameFromFigPath(path: string): string {
  return filename(path) || 'Untitled'
}

export function downloadNameFromPath(path: string): string {
  return basename(path) || 'Untitled.fig'
}

export function figDownloadName(fileName: string, sourceFormat: string): string {
  return savesToSource(sourceFormat) ? fileName : `${filename(fileName) ?? fileName}.fig`
}
