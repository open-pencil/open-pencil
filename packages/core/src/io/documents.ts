import { findKey } from 'es-toolkit'
import { extname } from 'pathe'

import type { DocumentKind } from '@open-pencil/scene-graph'

import { ASEPRITE_EXTENSIONS } from './formats/aseprite/adapter'

/**
 * The file a document saves as: Figma's `.fig` for a design, `.jam` for a board, `.deck` for
 * slides, and Aseprite's `.aseprite` for pixel art.
 */
export const DOCUMENT_EXTENSIONS = {
  design: 'fig',
  board: 'jam',
  slides: 'deck',
  pixel: 'aseprite'
} as const satisfies Record<DocumentKind, string>

/** The extensions of Figma's archives, which the `.fig` reader opens: every kind's but pixel art's. */
export const FIG_ARCHIVE_EXTENSIONS: readonly string[] = [
  DOCUMENT_EXTENSIONS.design,
  DOCUMENT_EXTENSIONS.board,
  DOCUMENT_EXTENSIONS.slides
]

/**
 * The kind of document a file of this name holds by its extension: `.deck` slides, `.jam` a
 * board, `.aseprite` or `.ase` pixel art, `.fig` a design.
 */
export function documentKindOfFile(name: string): DocumentKind | undefined {
  const extension = extname(name).slice(1).toLowerCase()
  if (ASEPRITE_EXTENSIONS.includes(extension)) return 'pixel'
  return findKey(DOCUMENT_EXTENSIONS, (candidate) => candidate === extension)
}
