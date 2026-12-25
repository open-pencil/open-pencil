import * as v from 'valibot'

import type { RelativeSize, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  axisSizingUpdates,
  parseRelativeSize,
  relativeSizeError,
  relativeSizeUpdates,
  type LayoutSizingAxis
} from '@open-pencil/scene-graph/layout'

import { assertNodeEditable } from '#core/editor/capabilities'
import { applyLayerChanges } from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'
import { OpenPencilAPI } from '#core/openpencil-api'
import {
  layoutFactor,
  layoutSpacing,
  nodeIdInputSchema,
  defineTool,
  nodeNotFound
} from '#core/tools/schema'

export const setLayout = defineTool({
  name: 'set_layout',

  description: 'Set auto-layout (flexbox) on a frame. Direction, alignment, spacing, padding.',
  execution: { kind: 'sync', mutation: 'properties' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Frame node ID')),
    direction: v.optional(
      v.pipe(
        v.picklist(['HORIZONTAL', 'VERTICAL']),
        v.description('Layout direction (keeps current if omitted)')
      )
    ),
    spacing: v.optional(layoutSpacing('Gap between items (only changes if provided)')),
    padding: v.optional(layoutSpacing('Equal padding on all sides (only changes if provided)')),
    padding_horizontal: v.optional(layoutSpacing('Horizontal padding')),
    padding_vertical: v.optional(layoutSpacing('Vertical padding')),
    align: v.optional(
      v.pipe(
        v.picklist(['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN']),
        v.description('Primary axis alignment (only changes if provided)')
      )
    ),
    counter_align: v.optional(
      v.pipe(
        v.picklist(['MIN', 'CENTER', 'MAX', 'BASELINE']),
        v.description('Cross axis alignment (only changes if provided)')
      )
    ),
    flow_direction: v.optional(
      v.pipe(
        v.picklist(['AUTO', 'LTR', 'RTL']),
        v.description('Child flow direction for auto-layout. AUTO inherits from parent.')
      )
    )
  }),
  execute: (figma, args) => {
    const node = figma.getNodeById(args.id)
    if (!node) return nodeNotFound(args.id)

    const raw = graphOf(figma).getNode(args.id)
    if (!args.direction && raw?.layoutMode === 'NONE') {
      return {
        error: 'Frame has no auto-layout. Pass direction ("HORIZONTAL" or "VERTICAL") to enable it.'
      }
    }

    const wasNone = raw?.layoutMode === 'NONE'
    if (args.direction) node.layoutMode = args.direction
    if (wasNone) {
      node.primaryAxisSizingMode = 'AUTO'
      node.counterAxisSizingMode = 'AUTO'
    }
    if (args.spacing !== undefined) node.itemSpacing = args.spacing
    if (args.align !== undefined) node.primaryAxisAlignItems = args.align
    if (args.counter_align !== undefined) node.counterAxisAlignItems = args.counter_align
    if (args.flow_direction !== undefined)
      new OpenPencilAPI(figma).setLayoutDirection(node, args.flow_direction)

    if (args.padding !== undefined) {
      node.paddingTop = args.padding
      node.paddingRight = args.padding
      node.paddingBottom = args.padding
      node.paddingLeft = args.padding
    }
    if (args.padding_horizontal !== undefined) {
      node.paddingLeft = args.padding_horizontal
      node.paddingRight = args.padding_horizontal
    }
    if (args.padding_vertical !== undefined) {
      node.paddingTop = args.padding_vertical
      node.paddingBottom = args.padding_vertical
    }

    return { id: args.id, spacing: node.itemSpacing }
  }
})

export const setConstraints = defineTool({
  name: 'set_constraints',

  description: 'Set resize constraints for a node within its parent.',
  execution: { kind: 'sync', mutation: 'properties' },
  input: v.strictObject({
    id: nodeIdInputSchema,
    horizontal: v.optional(
      v.pipe(
        v.picklist(['MIN', 'CENTER', 'MAX', 'STRETCH', 'SCALE']),
        v.description('Horizontal constraint')
      )
    ),
    vertical: v.optional(
      v.pipe(
        v.picklist(['MIN', 'CENTER', 'MAX', 'STRETCH', 'SCALE']),
        v.description('Vertical constraint')
      )
    )
  }),
  execute: (figma, args) => {
    const node = figma.getNodeById(args.id)
    if (!node) return nodeNotFound(args.id)
    if (args.horizontal || args.vertical) {
      node.constraints = {
        horizontal: args.horizontal ?? node.constraints.horizontal,
        vertical: args.vertical ?? node.constraints.vertical
      }
    }
    return { id: args.id, constraints: node.constraints }
  }
})

export const setLayoutChild = defineTool({
  name: 'set_layout_child',

  description:
    'Configure a layer in its parent: sizing (FIXED/HUG/FILL), a relative width or height that follows its parent or viewport, grow, alignment, absolute positioning.',
  execution: { kind: 'sync', mutation: 'properties' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Child node ID')),
    sizing_horizontal: v.optional(
      v.pipe(v.picklist(['FIXED', 'HUG', 'FILL']), v.description('Horizontal sizing mode'))
    ),
    sizing_vertical: v.optional(
      v.pipe(v.picklist(['FIXED', 'HUG', 'FILL']), v.description('Vertical sizing mode'))
    ),
    grow: v.optional(layoutFactor('Flex grow factor (0 = fixed, 1 = grow)')),
    align_self: v.optional(
      v.pipe(
        v.picklist(['INHERIT', 'MIN', 'CENTER', 'MAX', 'STRETCH', 'BASELINE']),
        v.description('Self alignment override (cross-axis)')
      )
    ),
    positioning: v.optional(
      v.pipe(
        v.picklist(['AUTO', 'ABSOLUTE']),
        v.description('ABSOLUTE to take node out of auto-layout flow')
      )
    ),
    relative_width: v.optional(
      v.pipe(
        v.string(),
        v.description(
          'A width that follows a share of its basis as it resizes, as CSS: "50%" of the parent (inside its padding in auto layout) or "100vw" of the top-level frame. An empty string makes it fixed at its current width.'
        )
      )
    ),
    relative_height: v.optional(
      v.pipe(
        v.string(),
        v.description('As relative_width, for the height: "50%" of the parent or "100vh".')
      )
    )
  }),
  execute: (figma, args) => {
    const node = figma.getNodeById(args.id)
    if (!node) return nodeNotFound(args.id)
    const graph = graphOf(figma)
    // Shares are checked first, so one that cannot apply changes nothing.
    const relative = [
      ['HORIZONTAL', args.relative_width],
      ['VERTICAL', args.relative_height]
    ] as const
    const shares: Array<[LayoutSizingAxis, RelativeSize | null]> = []
    for (const [axis, share] of relative) {
      if (share === undefined) continue
      const parsed = parsedShare(graph, args.id, axis, share, args.positioning)
      if (parsed && 'error' in parsed) return parsed
      shares.push([axis, parsed])
    }
    const updated: string[] = []
    if (args.sizing_horizontal !== undefined) {
      node.layoutSizingHorizontal = args.sizing_horizontal
      updated.push('layoutSizingHorizontal')
    }
    if (args.sizing_vertical !== undefined) {
      node.layoutSizingVertical = args.sizing_vertical
      updated.push('layoutSizingVertical')
    }
    if (args.grow !== undefined) {
      node.layoutGrow = args.grow
      updated.push('layoutGrow')
    }
    if (args.align_self !== undefined) {
      node.layoutAlign = args.align_self
      updated.push('layoutAlign')
    }
    if (args.positioning !== undefined) {
      node.layoutPositioning = args.positioning
      updated.push('layoutPositioning')
    }
    // A share measures the parent as the changes above leave the layer in it, such as
    // positioned absolutely, outside the padding.
    for (const [axis, size] of shares) {
      assertNodeEditable(graph, args.id)
      const current = graph.getNode(args.id)
      if (!current) continue
      const updates = size
        ? relativeSizeUpdates(graph, current, axis, size)
        : axisSizingUpdates(graph, current, axis, 'FIXED')
      applyLayerChanges(graph, args.id, updates, figma.groupFitOptions)
      updated.push(axis === 'HORIZONTAL' ? 'relativeWidth' : 'relativeHeight')
    }
    return { id: args.id, updated }
  }
})

/**
 * The share written for a tool, null to make the axis fixed, or why it cannot be set where the
 * call's `positioning` leaves the layer.
 */
function parsedShare(
  graph: SceneGraph,
  id: string,
  axis: LayoutSizingAxis,
  share: string,
  positioning: SceneNode['layoutPositioning'] | undefined
): RelativeSize | null | { error: string } {
  const found = graph.getNode(id)
  if (!found) return { error: `Node "${id}" not found` }
  // Checked as the call leaves the layer: positioned absolutely, a grid child takes a share.
  const node = { ...found, layoutPositioning: positioning ?? found.layoutPositioning }
  if (!share.trim()) return null
  const size = parseRelativeSize(share, axis)
  if (!size) {
    const unit = axis === 'HORIZONTAL' ? 'vw' : 'vh'
    return { error: `"${share}" is not a share such as 50% or 100${unit}` }
  }
  const problem = relativeSizeError(graph, node, size.basis)
  return problem ? { error: problem } : size
}
