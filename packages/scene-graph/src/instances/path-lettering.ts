import { isEqual } from 'es-toolkit/predicate'

import { copyDerivedGlyphs, copyGeometryPaths } from '../copy'
import { TEXT_SHAPING_FIELDS } from '../fields/text'
import type { SceneNode } from '../types'
import { STROKE_OUTLINE_FIELDS } from './vector-geometry'

/** What decides how a text's letters stand on its path. */
const LETTERING_FIELDS = [...TEXT_SHAPING_FIELDS, 'width', 'height'] as const

/**
 * Gives a copy of a text on a path its component's letters along with the characters or style a
 * sync brings it. New text clears the path it was laid out on unless its letters come with it, and
 * only the edit of the component lays them out. A copy with words, style, or size of its own has
 * letters of its own, which the component's would not fit.
 */
export function followPathLettering(
  updates: Partial<SceneNode>,
  copy: SceneNode,
  source: SceneNode
): void {
  if (source.type !== 'TEXT' || !source.textPathData || !source.derivedTextGlyphs) return
  const synced: SceneNode = { ...copy, ...updates }
  if (!LETTERING_FIELDS.every((field) => isEqual(synced[field], source[field]))) return
  const stands =
    copy.textPathData && LETTERING_FIELDS.every((field) => isEqual(copy[field], source[field]))
  if (stands) return
  updates.textPathData = structuredClone(source.textPathData)
  updates.textPathBox = source.textPathBox ? { ...source.textPathBox } : null
  updates.derivedTextGlyphs = copyDerivedGlyphs(source.derivedTextGlyphs)
  // Outlines of the component's stroke fit only a copy stroked as it is; otherwise the canvas draws
  // the stroke from the letters.
  const strokesAlike = STROKE_OUTLINE_FIELDS.every((field) => isEqual(synced[field], source[field]))
  updates.strokeGeometry = strokesAlike ? copyGeometryPaths(source.strokeGeometry) : []
}
