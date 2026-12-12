import type { Tool } from '@open-pencil/core'

import { CANVAS_TOOLS, type CanvasToolContext, type CanvasToolPointer } from './registry'

/** Starts what a press does: the middle button pans with any tool, others go to the active tool. */
export function pressCanvasTool(pointer: CanvasToolPointer, context: CanvasToolContext) {
  const tool =
    pointer.event.button === 1 ? CANVAS_TOOLS.HAND : CANVAS_TOOLS[context.editor.state.activeTool]
  tool.press(pointer, context)
}

/** Lets the active tool show what the pointer is over while no drag is held. */
export function hoverCanvasTool(pointer: CanvasToolPointer, context: CanvasToolContext) {
  CANVAS_TOOLS[context.editor.state.activeTool].hover?.(pointer, context)
}

/**
 * Lets a tool show what Alt going down or up changes: the active one, or the one whose drag is
 * held, which can outlive it, as a zoom drag outlives Z.
 */
export function altCanvasTool(
  held: boolean,
  context: CanvasToolContext,
  tool: Tool = context.editor.state.activeTool
) {
  CANVAS_TOOLS[tool].alt?.(held, context)
}
