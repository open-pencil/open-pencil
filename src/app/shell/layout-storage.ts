import { clamp } from 'es-toolkit'
import * as v from 'valibot'

import { IS_BROWSER } from '@open-pencil/core/constants'

import { remToPx } from './root-font-size'

/**
 * Left panel, canvas, and right panel, in percent, as every release has kept them; the stable
 * release reads it, so it stays as it was (`src/AGENTS.md`).
 */
const EDITOR_LAYOUT_KEY = 'open-pencil:editor-layout'
/**
 * Which sidebars a person resized and to what, each null while it follows the default, with the
 * layout last written beside them under `EDITOR_LAYOUT_KEY`.
 */
const SIDEBAR_WIDTHS_KEY = 'open-pencil:editor-sidebar-widths'
/**
 * The left panel's share of the window, in percent, when the editor first opens at the default
 * interface size; a larger interface widens it by the same factor.
 */
const DEFAULT_LEFT_PANEL = 18
/** The root font size the left panel's share is set for. */
const DEFAULT_REM_PX = 16
/**
 * How wide the right panel opens, in rem, whatever the window's width: wide enough for its fields
 * and the AI chat at the interface size, without growing on a large screen as a share would.
 */
const DEFAULT_RIGHT_PANEL_REM = 16
/** The window width a layout is made for before there is a window, as in tests. */
const NOMINAL_WINDOW_WIDTH = 1280

/**
 * Left panel, canvas, and right panel, in percent of the window, as the splitter takes them. It
 * reads the root font size reactively, so a computed default follows the interface size.
 */
export function defaultEditorLayout(): number[] {
  const width = IS_BROWSER && window.innerWidth > 0 ? window.innerWidth : NOMINAL_WINDOW_WIDTH
  // Within the panels' own limits in EditorWorkspace.vue.
  const left = clamp((DEFAULT_LEFT_PANEL * remToPx(1)) / DEFAULT_REM_PX, 10, 30)
  const right = clamp((remToPx(DEFAULT_RIGHT_PANEL_REM) / width) * 100, 10, 30)
  return [left, 100 - left - right, right]
}

/**
 * The sidebar widths a person set, in percent of the window: the left and the right, each null
 * until that sidebar is resized, as it follows the default for the interface size until then.
 */
export type SavedEditorLayout = [left: number | null, right: number | null]

const editorLayoutTupleSchema = v.strictTuple([v.number(), v.number(), v.number()])

const sidebarWidthsSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.strictObject({
    widths: v.strictTuple([v.nullable(v.number()), v.nullable(v.number())]),
    layout: editorLayoutTupleSchema
  })
)

const editorLayoutSchema = v.pipe(v.string(), v.parseJson(), editorLayoutTupleSchema)

function sameLayout(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/**
 * The sidebar widths a person set by resizing; both null while they have resized neither. The
 * stable release keeps only the whole layout, and a nightly runs on the same data: a layout it
 * no longer finds as it wrote it was saved by a release that keeps both sidebars as they were,
 * so both count as set.
 */
export function loadEditorLayout(): SavedEditorLayout {
  if (!IS_BROWSER) return [null, null]
  try {
    const layout = v.safeParse(editorLayoutSchema, window.localStorage.getItem(EDITOR_LAYOUT_KEY))
    const own = v.safeParse(sidebarWidthsSchema, window.localStorage.getItem(SIDEBAR_WIDTHS_KEY))
    if (!layout.success) return own.success ? own.output.widths : [null, null]
    if (own.success && sameLayout(own.output.layout, layout.output)) return own.output.widths
    return [layout.output[0], layout.output[2]]
  } catch {
    return [null, null]
  }
}

/** Saves the sidebar widths a person set, and the whole layout as the stable release reads it. */
export function saveEditorLayout(widths: SavedEditorLayout): void {
  if (!IS_BROWSER) return
  const fallback = defaultEditorLayout()
  const left = widths[0] ?? fallback[0]
  const right = widths[1] ?? fallback[2]
  const layout = [left, 100 - left - right, right]
  window.localStorage.setItem(EDITOR_LAYOUT_KEY, JSON.stringify(layout))
  window.localStorage.setItem(SIDEBAR_WIDTHS_KEY, JSON.stringify({ widths, layout }))
}
