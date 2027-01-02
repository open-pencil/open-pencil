import type {
  DerivedTextGlyph,
  GridPosition,
  GridTrack,
  SceneGraph,
  SceneNode
} from '@open-pencil/scene-graph'

import type { ShapedText } from '../derived-text/build'
import { standardStyleNamer, type StyleNamer } from '../font/style'
import type { GridAxis } from '../grid/fields'
import type { OutlineCommand } from '../path/commands'

/**
 * A glyph where it stands, as saved and shaped glyphs both give it, with its outline: saved
 * glyphs keep it as command bytes, shaped ones as commands, or none when unknown.
 */
export type PlacedTextGlyph = Pick<
  DerivedTextGlyph,
  'x' | 'y' | 'firstCharacter' | 'advance' | 'fontSize' | 'scaleX' | 'scaleY'
> & { commandsBlob?: Uint8Array; commands?: OutlineCommand[] | null }

/** One underline or strikethrough on one line, by the first character it decorates. */
export interface TextDecorationRecord {
  firstCharacter: number
  x: number
  y: number
  width: number
  height: number
}

/** A grid as layout resolves it: all its tracks, and the cell each layer it places sits in. */
export interface GridLayout {
  tracks: Readonly<Record<GridAxis, readonly GridTrack[]>>
  cells: ReadonlyMap<string, GridPosition>
}

/** Engine services the `.fig` writer needs but cannot provide without text shaping and layout. */
export interface FigNodeChangeExportRuntime {
  /** Lay the node's text out at its width as the renderer draws it, or `null` when it cannot. */
  shapeText(node: SceneNode): ShapedText | null
  /** The node's underlines and strikethroughs over these glyphs, as Figma saves them. */
  textDecorations(node: SceneNode, glyphs: readonly PlacedTextGlyph[]): TextDecorationRecord[]
  /** The name a family's font gives its face at a weight and slant, which Figma finds it by. */
  fontStyleName: StyleNamer
  /** The tracks and cells of a grid, those it adds or fills by itself included. */
  gridLayout(graph: SceneGraph, frame: SceneNode): GridLayout
}

export const EMPTY_EXPORT_RUNTIME: FigNodeChangeExportRuntime = {
  shapeText: () => null,
  textDecorations: () => [],
  fontStyleName: standardStyleNamer,
  gridLayout: (_graph, frame) => ({
    tracks: { column: frame.gridTemplateColumns, row: frame.gridTemplateRows },
    cells: new Map()
  })
}
