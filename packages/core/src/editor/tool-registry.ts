import type { Tool } from './types'

export interface EditorToolDef {
  key: Tool
  label: string
  shortcut: string
  flyout?: Tool[]
}

export const EDITOR_TOOLS: EditorToolDef[] = [
  { key: 'SELECT', label: 'Move', shortcut: 'V', flyout: ['SELECT', 'SCALE'] },
  { key: 'FRAME', label: 'Frame', shortcut: 'F', flyout: ['FRAME', 'SECTION'] },
  {
    key: 'RECTANGLE',
    label: 'Rectangle',
    shortcut: 'R',
    flyout: ['RECTANGLE', 'LINE', 'ELLIPSE', 'POLYGON', 'STAR']
  },
  { key: 'PEN', label: 'Pen', shortcut: 'P', flyout: ['PEN', 'PENCIL'] },
  { key: 'TEXT', label: 'Text', shortcut: 'T' },
  { key: 'SPEC', label: 'Spec', shortcut: 'D' },
  // Figma's S is Slice, and FigJam's sticky tool has no key in Figma Design.
  { key: 'STICKY', label: 'Sticky note', shortcut: '' },
  // FigJam's R; here R is the rectangle, as in Figma Design.
  { key: 'SHAPE_WITH_TEXT', label: 'Shape', shortcut: '' },
  // FigJam's X; Figma Design has no connector tool to take a key from.
  { key: 'CONNECTOR', label: 'Connector', shortcut: '' },
  // A sprite's tools, offered in pixel documents.
  { key: 'PIXEL_PENCIL', label: 'Pencil', shortcut: 'B' },
  { key: 'PIXEL_ERASER', label: 'Eraser', shortcut: 'E' },
  { key: 'PIXEL_FILL', label: 'Paint bucket', shortcut: 'G' },
  { key: 'HAND', label: 'Hand', shortcut: 'H' },
  { key: 'COMMENT', label: 'Comment', shortcut: 'C' }
]

export const TOOL_SHORTCUTS: Partial<Record<string, Tool>> = {
  V: 'SELECT',
  K: 'SCALE',
  F: 'FRAME',
  A: 'FRAME',
  'Shift+S': 'SECTION',
  R: 'RECTANGLE',
  O: 'ELLIPSE',
  L: 'LINE',
  T: 'TEXT',
  D: 'SPEC',
  P: 'PEN',
  'Shift+P': 'PENCIL',
  H: 'HAND',
  C: 'COMMENT',
  I: 'EYEDROPPER'
}

/** A deck's tool keys: a design's, but Shift+S adds a slide, as in Figma Slides. */
export const DECK_TOOL_SHORTCUTS: Partial<Record<string, Tool>> = Object.fromEntries(
  Object.entries(TOOL_SHORTCUTS).filter(([key]) => key !== 'Shift+S')
)

/**
 * The tools a board offers, as FigJam's toolbar does: moving, panning, and zooming, sticky notes,
 * shapes, connectors, sections, text, and comments, without Figma Design's drawing tools.
 */
export const BOARD_TOOLS: ReadonlySet<Tool> = new Set<Tool>([
  'SELECT',
  'HAND',
  'ZOOM',
  'STICKY',
  'SHAPE_WITH_TEXT',
  'CONNECTOR',
  'SECTION',
  'TEXT',
  'COMMENT'
])

/** A board's tool keys, as in FigJam: S places a sticky note, R a shape, and X a connector. */
export const BOARD_TOOL_SHORTCUTS: Partial<Record<string, Tool>> = {
  V: 'SELECT',
  H: 'HAND',
  S: 'STICKY',
  'Shift+S': 'SECTION',
  R: 'SHAPE_WITH_TEXT',
  X: 'CONNECTOR',
  T: 'TEXT',
  C: 'COMMENT'
}

/**
 * The tools a pixel document offers, as Aseprite's do: moving, the pencil, eraser and fill,
 * panning, zooming, and comments. Shapes, text, and paths would not save into its `.aseprite`.
 */
export const PIXEL_TOOLS: ReadonlySet<Tool> = new Set<Tool>([
  'SELECT',
  'PIXEL_PENCIL',
  'PIXEL_ERASER',
  'PIXEL_FILL',
  'HAND',
  'ZOOM',
  'COMMENT'
])

/** A pixel document's tool keys, Aseprite's for its pencil (B), eraser (E), and fill (G). */
export const PIXEL_TOOL_SHORTCUTS: Partial<Record<string, Tool>> = {
  V: 'SELECT',
  B: 'PIXEL_PENCIL',
  E: 'PIXEL_ERASER',
  G: 'PIXEL_FILL',
  H: 'HAND',
  C: 'COMMENT'
}
