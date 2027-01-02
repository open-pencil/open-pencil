import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  SIZE_CONSTRAINT_FIELDS,
  TEXT_LAYOUT_FIELDS,
  TEXT_SHAPING_FIELDS
} from '@open-pencil/scene-graph/fields'

import { syncSourceLayers } from './live-component-edits'

const GLYPH_FIELDS = [
  ...TEXT_SHAPING_FIELDS,
  ...TEXT_LAYOUT_FIELDS,
  ...SIZE_CONSTRAINT_FIELDS,
  'fontStyle',
  'textTruncation',
  'textPathData',
  'textPathBox'
] as const

export interface DerivedSize {
  width: number
  height: number
  text?: Pick<SceneNode, (typeof GLYPH_FIELDS)[number] | 'derivedTextGlyphs' | 'derivedLayout'>
}

export function captureDerivedSize(node: SceneNode): DerivedSize {
  const size: DerivedSize = { width: node.width, height: node.height }
  if (node.type === 'TEXT' && (node.derivedTextGlyphs || node.derivedLayout)) {
    size.text = pick(node, [...GLYPH_FIELDS, 'derivedTextGlyphs', 'derivedLayout'])
  }
  return size
}

/**
 * Restore the file's sizes and matching text caches after instance sync. Keep each dimension
 * edited live on the source layer or its component.
 */
export function restoreDerivedSizes(
  graph: SceneGraph,
  derivedSizes: ReadonlyMap<string, DerivedSize>
): void {
  graph.preserveSourceMetadataDuring(() => {
    for (const [id, size] of derivedSizes) {
      const node = graph.getNode(id)
      if (!node) continue
      const edited = new Set(
        syncSourceLayers(graph, node).flatMap((layer) => layer.source.editedFields)
      )
      const updates: Partial<SceneNode> = {}
      if (node.width !== size.width && !edited.has('width')) updates.width = size.width
      if (node.height !== size.height && !edited.has('height')) updates.height = size.height
      if (Object.keys(updates).length === 0) continue
      // Restore both caches together so auto-width layout does not remeasure the saved text.
      const saved = size.text
      if (saved && GLYPH_FIELDS.every((key) => isEqual(saved[key], updates[key] ?? node[key]))) {
        updates.derivedTextGlyphs = saved.derivedTextGlyphs
        updates.derivedLayout = saved.derivedLayout
      }
      graph.updateNode(id, updates)
    }
  })
}
