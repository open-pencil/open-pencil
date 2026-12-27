import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  completeGeneratedCopy,
  hasLayerOverride,
  instanceLayerSource,
  isInstanceLayerId
} from '@open-pencil/scene-graph/instances'
import { scaleFieldValue } from '@open-pencil/scene-graph/scaling'

import { generatedFrameCodec } from '../node-change/generated/codecs'
import type { InstanceOccurrence } from './occurrence/types'
import type { SourceChild } from './source-children'

/**
 * Completes the generated frames among an instance's copies from the frames they copy, once the
 * instance's overrides are recorded: a copy's record holds what the instance changes, and its
 * component's layer holds the rest.
 */
export function completeGeneratedCopies(
  graph: SceneGraph,
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>,
  sourceChildren: ReadonlyMap<InstanceOccurrence, SourceChild>,
  blobs: Uint8Array[]
): void {
  for (const [occurrence, copy] of nodes) {
    const codec = generatedFrameCodec(copy.type)
    const child = codec && sourceChildren.get(occurrence)
    const source = child && graph.getNode(child.id)
    const instance = child && nodes.get(child.scope)
    if (!codec || !source || !instance || !isInstanceLayerId(copy.id)) continue
    const fields = Object.keys(codec.fields(copy, occurrence.properties, blobs))
    completeGeneratedCopy(graph, instance, source, copy, fields as Array<keyof SceneNode>)
  }
}

/** Generated frames a pass built whose records name other layers, linked once all of them exist. */
export interface GeneratedLinks {
  /** Remembers a frame to link, unless its type's records name no layers. */
  add(frame: SceneNode, record: NodeChange): void
  link(graph: SceneGraph, layerOf: (sourceId: string) => string | undefined): void
}

export function createGeneratedLinks(): GeneratedLinks {
  const records = new Map<SceneNode, NodeChange>()
  const copies = new Set<SceneNode>()
  return {
    add(frame, record) {
      if (!generatedFrameCodec(frame.type)?.link) return
      if (isInstanceLayerId(frame.id)) copies.add(frame)
      else records.set(frame, record)
    },
    link(graph, layerOf) {
      for (const [frame, record] of records) {
        const links = generatedFrameCodec(frame.type)?.link?.(graph, frame, record, layerOf)
        if (links) graph.updateNode(frame.id, links)
      }
      // A copy joins the layers the frame it copies joins, and a component is built before the
      // instances showing it, so each finds its source linked.
      for (const copy of copies) {
        const source = instanceLayerSource(graph, copy)
        if (!source) continue
        const scale = copy.componentScale / source.componentScale
        for (const field of ['connectorStart', 'connectorEnd'] as const)
          if (!hasLayerOverride(graph, copy, field))
            graph.updateNode(copy.id, {
              [field]: structuredClone(scaleFieldValue(field, source[field], scale))
            })
      }
    }
  }
}
