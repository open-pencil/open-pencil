import type { Tool } from '@open-pencil/core'
import { svgDataURL } from '@open-pencil/scene-graph/images'

import commentCursorSVG from '#vue/shared/assets/cursors/comment.svg?raw'
import eyedropperCursorSVG from '#vue/shared/assets/cursors/eyedropper.svg?raw'
import handGrabCursorSVG from '#vue/shared/assets/cursors/hand-grab.svg?raw'
import handCursorSVG from '#vue/shared/assets/cursors/hand.svg?raw'
import penCursorSVG from '#vue/shared/assets/cursors/pen.svg?raw'
import pencilCursorSVG from '#vue/shared/assets/cursors/pencil.svg?raw'
import scaleCursorSVG from '#vue/shared/assets/cursors/scale.svg?raw'
import zoomInCursorSVG from '#vue/shared/assets/cursors/zoom-in.svg?raw'
import zoomOutCursorSVG from '#vue/shared/assets/cursors/zoom-out.svg?raw'
import { isWebKitGTK } from '#vue/shared/engine'

function svgCursor(svg: string, x: number, y: number, fallback: string): string {
  return `url("${svgDataURL(svg)}") ${x} ${y}, ${fallback}`
}

/**
 * WebKitGTK on GTK3 hands image cursors to the compositor unscaled, so on a scaled
 * screen they come out about twice the size of the system arrow and blurred. Where
 * the cursor theme has the same cursor, it takes the theme's, which GTK sizes like
 * the arrow.
 */
const PREFER_THEME_CURSORS = isWebKitGTK()

function themedCursor(svg: string, x: number, y: number, name: string): string {
  return PREFER_THEME_CURSORS ? name : svgCursor(svg, x, y, name)
}

/** The pen nib, pointing at its tip. */
export const PEN_CURSOR = svgCursor(penCursorSVG, 4, 4, 'crosshair')
/** The pencil, pointing at its tip in the lower left. */
const PENCIL_CURSOR = svgCursor(pencilCursorSVG, 4, 20, 'crosshair')
/** The eyedropper, pointing at its tip in the lower left. */
const EYEDROPPER_CURSOR = svgCursor(eyedropperCursorSVG, 4, 20, 'crosshair')
/** The scale tool's arrows and centre box. */
const SCALE_CURSOR = svgCursor(scaleCursorSVG, 12, 12, 'nwse-resize')
/** A speech bubble whose tail tip places the comment pin. */
const COMMENT_CURSOR = svgCursor(commentCursorSVG, 5, 24, 'crosshair')
/** The open hand of the hand tool. */
const HAND_CURSOR = themedCursor(handCursorSVG, 16, 16, 'grab')
/** The closed hand while a pan drag is held. */
export const HAND_GRAB_CURSOR = themedCursor(handGrabCursorSVG, 16, 16, 'grabbing')
/** A magnifier with a plus, its lens centred on the point a click zooms about. */
const ZOOM_IN_CURSOR = themedCursor(zoomInCursorSVG, 16, 16, 'zoom-in')
/** The magnifier with a minus, while Alt turns the zoom tool outward. */
export const ZOOM_OUT_CURSOR = themedCursor(zoomOutCursorSVG, 16, 16, 'zoom-out')

const TOOL_CURSORS: Record<Tool, string> = {
  SELECT: 'default',
  FRAME: 'crosshair',
  SECTION: 'crosshair',
  RECTANGLE: 'crosshair',
  ELLIPSE: 'crosshair',
  LINE: 'crosshair',
  POLYGON: 'crosshair',
  STAR: 'crosshair',
  TEXT: 'text',
  STICKY: 'crosshair',
  SPEC: 'crosshair',
  SHAPE_WITH_TEXT: 'crosshair',
  CONNECTOR: 'crosshair',
  PEN: PEN_CURSOR,
  PENCIL: PENCIL_CURSOR,
  HAND: HAND_CURSOR,
  COMMENT: COMMENT_CURSOR,
  EYEDROPPER: EYEDROPPER_CURSOR,
  SCALE: SCALE_CURSOR,
  ZOOM: ZOOM_IN_CURSOR
}

export function toolCursor(tool: Tool, override?: string | null): string {
  if (override) return override
  return TOOL_CURSORS[tool]
}
