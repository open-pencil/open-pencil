import { isEqual } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode, SharedStyleKind } from '@open-pencil/scene-graph'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import {
  newSharedStyleId,
  SHARED_STYLE_FIELDS,
  sharedStylePatch,
  sharedStyleRefKey,
  sharedStyleTypeForKind
} from '@open-pencil/scene-graph/shared-styles'

import type { NoteLoss } from './fields'
import { guid, list, record, type PixsoLayer } from './wire'

const REFERENCES = [
  ['fill', 'inheritFillStyleID'],
  ['stroke', 'inheritStrokeStyleID'],
  ['text', 'inheritTextStyleID'],
  ['effect', 'inheritEffectStyleID'],
  ['grid', 'inheritGridStyleID']
] as const

interface Definition {
  raw: RuntimeMessage
  node: SceneNode
  id: string
}

// A link is a promise about *future* edits. Don't attach a local value just
// because it refers to a style, or a different variable currently looks alike.
function matches(kind: SharedStyleKind, raw: RuntimeMessage, target: SceneNode, style: Definition) {
  if (
    kind === 'text' &&
    (target.type !== 'TEXT' || raw.isOverrideOverTextStyle === true || target.styleRuns.length)
  )
    return false
  if (kind === 'fill' || kind === 'stroke') {
    const paints = list(kind === 'fill' ? raw.fillPaints : raw.strokePaints)
    const source = list(style.raw.fillPaints)
    if (
      !source.length ||
      source.length !== style.node.fills.length ||
      paints.length !== source.length
    )
      return false
    if (
      !paints.every((paint, index) =>
        isEqual(record(paint)?.colorVar, record(source[index])?.colorVar)
      )
    )
      return false
  }
  if (kind === 'stroke')
    return isEqual(target.strokes, sharedStylePatch('stroke', target, style.id, style.node).strokes)
  if (kind === 'grid' && style.node.layoutGrids.length !== list(style.raw.layoutGrids).length)
    return false
  if (kind === 'effect' && style.node.effects.length !== list(style.raw.effects).length)
    return false
  return SHARED_STYLE_FIELDS[kind].every((field) => isEqual(target[field], style.node[field]))
}

/** Only live definitions actually placed in this document can receive links. */
export class PixsoSharedStyles {
  private readonly definitions = new Map<string, Definition>()

  constructor(private readonly graph: SceneGraph) {}

  register(layer: PixsoLayer, node: SceneNode, note: NoteLoss) {
    const { raw } = layer
    const type = raw.styleType
    if (!type || raw.phase === 'DELETED' || raw.phase === 'REMOVED') return
    if (type !== 'FILL' && type !== 'TEXT' && type !== 'EFFECT' && type !== 'GRID') {
      note('unsupported-style-type')
      return
    }
    const id = newSharedStyleId()
    this.graph.updateNode(node.id, {
      sharedStyleType: type,
      internalOnly: true,
      source: { ...createDefaultSourceMetadata(), id }
    })
    this.definitions.set(layer.id, { raw, node, id })
  }

  link(raw: RuntimeMessage, node: SceneNode, note: NoteLoss) {
    let links: Partial<SceneNode> | undefined
    for (const [kind, key] of REFERENCES) {
      const ref = guid(raw[key])
      if (!ref || ref === '0:0' || ref === '4294967295:4294967295') continue
      const style = this.definitions.get(ref)
      if (!style || style.node.sharedStyleType !== sharedStyleTypeForKind(kind)) {
        note('style-reference-unresolved')
        continue
      }
      if (!matches(kind, raw, node, style)) {
        note('style-local-value')
        continue
      }
      links ??= {}
      links[sharedStyleRefKey(kind)] = style.id
    }
    if (links) this.graph.updateNode(node.id, links)
  }
}
