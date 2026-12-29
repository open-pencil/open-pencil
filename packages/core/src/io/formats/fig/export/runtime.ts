import type { CanvasKit } from '@open-pencil/canvaskit'
import {
  EMPTY_EXPORT_RUNTIME,
  type FigNodeChangeExportRuntime,
  type GridLayout,
  type PlacedTextGlyph,
  type TextDecorationRecord
} from '@open-pencil/fig/node-change'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { getCanvasKit } from '#core/canvaskit'
import { withTextShaper } from '#core/io/shaping'
import { gridCells, tracksAround } from '#core/layout/grid/cells'
import { textDecorationRects, type DecoratedGlyph } from '#core/text/decorations'
import { faceStyleName } from '#core/text/font/names'
import { outlineInk, savedGlyphInk } from '#core/text/ink'

function decoratedGlyph(glyph: PlacedTextGlyph): DecoratedGlyph {
  const { commandsBlob, commands } = glyph
  return {
    ...glyph,
    ink: (top, bottom) => {
      if (commandsBlob) return savedGlyphInk(commandsBlob, glyph, top, bottom)
      return commands ? outlineInk(commands, glyph.x, glyph.y, top, bottom) : null
    }
  }
}

/** Decorations as Figma saves them, over glyphs saved or just shaped. */
function textDecorations(
  node: SceneNode,
  glyphs: readonly PlacedTextGlyph[]
): TextDecorationRecord[] {
  return textDecorationRects(node, glyphs.map(decoratedGlyph)).map(
    ({ firstCharacter, x, y, width, height }) => ({ firstCharacter, x, y, width, height })
  )
}

/** Resolves each grid once for a whole write, whose every layer in the grid asks for it. */
function gridLayouts(): FigNodeChangeExportRuntime['gridLayout'] {
  const known = new WeakMap<SceneNode, GridLayout>()
  return (graph, frame) => {
    const saved = known.get(frame)
    if (saved) return saved
    const cells = gridCells(graph, frame)
    const tracks = {
      column: tracksAround(frame, 'column', cells),
      row: tracksAround(frame, 'row', cells)
    }
    const layout = { cells, tracks }
    known.set(frame, layout)
    return layout
  }
}

function needsShaping(graph: SceneGraph): boolean {
  for (const node of graph.nodes.values()) {
    if (node.type === 'TEXT' && node.text && !node.derivedTextGlyphs?.length) return true
  }
  return false
}

/** Run a `.fig` or Figma clipboard write with text shaping. */
export async function withFigExportRuntime<T>(
  graph: SceneGraph,
  ck: CanvasKit | undefined,
  write: (runtime: FigNodeChangeExportRuntime) => Promise<T>
): Promise<T> {
  const services = { textDecorations, fontStyleName: faceStyleName, gridLayout: gridLayouts() }
  if (!needsShaping(graph)) return write({ ...EMPTY_EXPORT_RUNTIME, ...services })
  return withTextShaper(ck ?? (await getCanvasKit()), (shapeText) =>
    write({ shapeText, ...services })
  )
}
