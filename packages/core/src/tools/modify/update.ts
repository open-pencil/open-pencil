import * as v from 'valibot'

import type { SceneNode } from '@open-pencil/scene-graph'
import { styleDetachmentChanges } from '@open-pencil/scene-graph/shared-styles'
import { appendAll } from '@open-pencil/std/arrays'

import { assertNodeEditable } from '#core/editor/capabilities'
import type { FigmaNodeProxy } from '#core/figma-api'
import { applyLayerChanges, prepareFollowedFieldEdit } from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'
import {
  layoutAngle,
  layoutSkew,
  layoutFontSize,
  layoutLength,
  layoutPosition,
  toolNumber,
  nodeIdInputSchema,
  defineTool,
  nodeNotFound
} from '#core/tools/schema'

import { space3dInputs, turnInSpace } from './space'

/** The size of a layer and how auto layout or its text sizes it, which a resize may change. */
function sizing(node: FigmaNodeProxy) {
  return {
    width: node.width,
    height: node.height,
    layoutSizingHorizontal: node.layoutSizingHorizontal,
    layoutSizingVertical: node.layoutSizingVertical,
    textAutoResize: node.textAutoResize
  }
}

/**
 * Resizes a layer and names what the resize changed: a layer inside an instance keeps its size,
 * as in Figma, while an auto layout frame or a text given its own size stops sizing itself.
 */
function resized(node: FigmaNodeProxy, width = node.width, height = node.height): string[] {
  const before = sizing(node)
  node.resize(width, height)
  const after = sizing(node)
  const changed = after.width !== before.width || after.height !== before.height ? ['size'] : []
  for (const key of ['layoutSizingHorizontal', 'layoutSizingVertical', 'textAutoResize'] as const)
    if (after[key] !== before[key]) changed.push(key)
  return changed
}

export const updateNode = defineTool({
  name: 'update_node',

  description:
    'Update properties of an existing node: position, size, rotation, skew, 3D transform, perspective, opacity, corner radius, visibility, lock, name, text, font.',
  execution: { kind: 'sync', mutation: 'properties' },
  input: v.strictObject({
    id: nodeIdInputSchema,
    x: v.optional(layoutPosition('X position')),
    y: v.optional(layoutPosition('Y position')),
    width: v.optional(layoutLength('Width', 1)),
    height: v.optional(layoutLength('Height', 1)),
    rotation: v.optional(layoutAngle('Rotation in degrees')),
    skew: v.optional(
      layoutSkew('Skew in degrees: how far the layer leans from upright, 0 for none')
    ),
    ...space3dInputs,
    opacity: v.optional(
      toolNumber(v.pipe(v.number(), v.minValue(0), v.maxValue(1), v.description('Opacity (0-1)')))
    ),
    corner_radius: v.optional(layoutLength('Corner radius')),
    visible: v.optional(v.pipe(v.boolean(), v.description('Visibility'))),
    locked: v.optional(v.pipe(v.boolean(), v.description('Locked'))),
    text: v.optional(v.pipe(v.string(), v.description('Text content (TEXT nodes)'))),
    text_direction: v.optional(
      v.pipe(v.picklist(['AUTO', 'LTR', 'RTL']), v.description('Text direction for TEXT nodes'))
    ),
    flow_direction: v.optional(
      v.pipe(
        v.picklist(['AUTO', 'LTR', 'RTL']),
        v.description('Auto-layout flow direction for FRAME nodes')
      )
    ),
    font_size: v.optional(layoutFontSize('Font size')),
    font_weight: v.optional(
      toolNumber(
        v.pipe(v.number(), v.minValue(100), v.maxValue(900), v.description('Font weight (100-900)'))
      )
    ),
    name: v.optional(v.pipe(v.string(), v.description('Layer name')))
  }),
  execute: (figma, args) => {
    const node = figma.getNodeById(args.id)
    if (!node) return nodeNotFound(args.id)
    assertNodeEditable(graphOf(figma), args.id)
    // Written to the layer directly, since the plugin setters need a loaded font; an edit to a
    // text style's field leaves the style, as the editor's updates do.
    const editTypography = (changes: Partial<SceneNode>) => {
      const scene = graphOf(figma).getNode(args.id)
      if (scene) graphOf(figma).updateNode(args.id, styleDetachmentChanges(scene, changes))
    }
    const updated: string[] = []
    if (args.x !== undefined) {
      node.x = args.x
      updated.push('x')
    }
    if (args.y !== undefined) {
      node.y = args.y
      updated.push('y')
    }
    if (args.width !== undefined || args.height !== undefined)
      appendAll(updated, resized(node, args.width, args.height))
    if (args.rotation !== undefined) {
      node.rotation = args.rotation
      updated.push('rotation')
    }
    if (args.skew !== undefined) {
      const graph = graphOf(figma)
      const scene = graph.getNode(args.id)
      // The skew a layer has already claims no slot content, as nothing changes.
      if (scene && scene.skew !== args.skew) {
        prepareFollowedFieldEdit(graph, scene, null, 'relative-transform')
        applyLayerChanges(graph, args.id, { skew: args.skew }, figma.groupFitOptions)
      }
      updated.push('skew')
    }
    appendAll(updated, turnInSpace(figma, args.id, args))
    if (args.opacity !== undefined) {
      node.opacity = args.opacity
      updated.push('opacity')
    }
    if (args.corner_radius !== undefined) {
      node.cornerRadius = args.corner_radius
      updated.push('cornerRadius')
    }
    if (args.visible !== undefined) {
      node.visible = args.visible
      updated.push('visible')
    }
    if (args.locked !== undefined) {
      node.locked = args.locked
      updated.push('locked')
    }
    if (args.name !== undefined) {
      node.name = args.name
      updated.push('name')
    }
    if (args.text !== undefined) {
      graphOf(figma).updateNode(node.id, { text: args.text })
      updated.push('text')
    }
    if (args.text_direction !== undefined) {
      graphOf(figma).updateNode(node.id, {
        textDirection: args.text_direction
      })
      updated.push('textDirection')
    }
    if (args.flow_direction !== undefined) {
      graphOf(figma).updateNode(node.id, {
        layoutDirection: args.flow_direction
      })
      updated.push('layoutDirection')
    }
    if (args.font_size !== undefined) {
      editTypography({ fontSize: args.font_size })
      updated.push('fontSize')
    }
    if (args.font_weight !== undefined) {
      editTypography({ fontWeight: args.font_weight })
      updated.push('fontWeight')
    }
    return { id: args.id, updated }
  }
})
