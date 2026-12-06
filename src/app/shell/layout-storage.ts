import { clamp } from 'es-toolkit'
import * as v from 'valibot'

import { IS_BROWSER } from '@open-pencil/core/constants'

import { remToPx } from './root-font-size'

const EDITOR_LAYOUT_KEY = 'open-pencil:editor-layout'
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

const savedLayoutSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.strictTuple([v.nullable(v.number()), v.nullable(v.number())])
)

/** The sidebar widths a person set by resizing; both null while they have resized neither. */
export function loadEditorLayout(): SavedEditorLayout {
  if (!IS_BROWSER) return [null, null]
  try {
    const parsed = v.safeParse(savedLayoutSchema, window.localStorage.getItem(EDITOR_LAYOUT_KEY))
    return parsed.success ? parsed.output : [null, null]
  } catch {
    return [null, null]
  }
}

export function saveEditorLayout(layout: SavedEditorLayout): void {
  if (!IS_BROWSER) return
  window.localStorage.setItem(EDITOR_LAYOUT_KEY, JSON.stringify(layout))
}
