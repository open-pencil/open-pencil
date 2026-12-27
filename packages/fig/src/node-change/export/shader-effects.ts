import type { NodeChange as KiwiNodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import { orderKeyBetween } from '@open-pencil/scene-graph/order-keys'
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'
import {
  AROUND_SHADER_FRAME,
  readShaderPaints,
  shaderEffectFrame,
  withShaderPaints
} from '@open-pencil/scene-graph/shaders'

import { mergePluginData } from '../plugin-data'
import { claimNewGuid, KIWI_EFFECT_TYPE, type SceneNodeToKiwiContext } from './context'

/**
 * Effects a frame standing in for its layer keeps, under the archive's names: those drawn around
 * the frame rather than taken in by its Shader effect.
 */
const AROUND_FRAME = new Set([...AROUND_SHADER_FRAME].map((type) => KIWI_EFFECT_TYPE[type]))

/**
 * `node` with each of its Shader effects' entries noting where the effect stands among its effects
 * and the layer's own opacity, which a `.fig` keeps, since Figma has no such effect; reading the
 * file back puts them back (`restoreBakedShaderEffects`).
 */
export function withShaderEffectPlacement(node: SceneNode): SceneNode {
  const placed = node.effects.flatMap((effect, index) =>
    effect.type === 'SHADER' && effect.shader
      ? [{ image: effect.shader.image, index, visible: effect.visible }]
      : []
  )
  if (placed.length === 0) return node
  const shaders = readShaderPaints(node).flatMap((shader) => {
    const place = placed.find((item) => item.image === shader.image)
    return place
      ? [
          {
            ...shader,
            baked: { index: place.index, visible: place.visible, opacity: node.opacity }
          }
        ]
      : []
  })
  return {
    ...node,
    pluginData: withShaderPaints(node, [...node.fills, ...node.strokes], shaders, node.effects)
  }
}

/**
 * The record that stands in for `node` in Figma while a Shader effect draws it: a locked rectangle
 * just above the layer and below the order key `nextOrderKey` finds, the same size and place,
 * filled with the effect's frame, with the shadows and blurs drawn around the layer. The layer
 * itself is written fully transparent, so it keeps its place in an auto layout. Null without a
 * visible Shader effect whose frame was drawn, and then the key is never looked up.
 */
export function shaderEffectFrameRecord(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  nextOrderKey: () => string | null,
  localIdCounter: { value: number }
): KiwiNodeChange | null {
  const frame = shaderEffectFrame(node)
  if (!frame?.imageHash || !context.graph.images.has(frame.imageHash) || !nc.parentIndex)
    return null
  const parent = node.parentId ? context.graph.getNode(node.parentId) : undefined
  const record: KiwiNodeChange = {
    guid: claimNewGuid(1, localIdCounter, context.assignedGuidValues),
    parentIndex: {
      guid: nc.parentIndex.guid,
      position: orderKeyBetween(nc.parentIndex.position, nextOrderKey())
    },
    type: 'RECTANGLE',
    name: node.name,
    visible: nc.visible,
    locked: true,
    opacity: nc.opacity,
    phase: 'CREATED',
    size: nc.size,
    transform: nc.transform,
    fillPaints: [context.fillToKiwiPaint(frame)],
    pluginData: mergePluginData(withPluginData([], OPEN_PENCIL_PLUGIN_DATA.shaderFrame, true))
  }
  if (nc.blendMode) record.blendMode = nc.blendMode
  const effects = nc.effects?.filter((effect) => AROUND_FRAME.has(effect.type))
  if (effects?.length) record.effects = effects
  if (parent && parent.layoutMode !== 'NONE') record.stackPositioning = 'ABSOLUTE'
  if (nc.horizontalConstraint) record.horizontalConstraint = nc.horizontalConstraint
  if (nc.verticalConstraint) record.verticalConstraint = nc.verticalConstraint
  context.serializeCornerRadii(node, record)
  moveOpacityBinding(nc, record)
  nc.opacity = 0
  return record
}

/**
 * Moves the layer's opacity variable to the frame standing in for it, with the modes the layer
 * sets: Figma resolves it on the frame it shows, and the layer stays transparent. Reading the file
 * back takes it from the frame.
 */
function moveOpacityBinding(nc: KiwiNodeChange, record: KiwiNodeChange): void {
  let moved = false
  for (const map of ['variableConsumptionMap', 'parameterConsumptionMap'] as const) {
    const entries = nc[map]?.entries
    const opacity = entries?.filter((entry) => entry.variableField === 'OPACITY') ?? []
    if (!entries || opacity.length === 0) continue
    record[map] = { entries: opacity }
    nc[map] = { ...nc[map], entries: entries.filter((entry) => entry.variableField !== 'OPACITY') }
    moved = true
  }
  if (moved && nc.variableModeBySetMap)
    record.variableModeBySetMap = structuredClone(nc.variableModeBySetMap)
}
