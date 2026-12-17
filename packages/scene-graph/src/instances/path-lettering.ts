import { isEqual } from 'es-toolkit/predicate'

import { copyDerivedGlyphs } from '../copy'
import { TEXT_SHAPING_FIELDS } from '../fields/text'
import { faceStyleKey } from '../font-style'
import type { SceneNode } from '../types'

/** What decides how a text's letters stand on its path, beside the face they are set in. */
const LETTERING_FIELDS = [...TEXT_SHAPING_FIELDS, 'width', 'height'] as const

/** Whether two texts' letters are drawn alike and stand alike on one path. */
function letteredAlike(a: SceneNode, b: SceneNode): boolean {
  return (
    faceStyleKey(a) === faceStyleKey(b) &&
    LETTERING_FIELDS.every((field) => isEqual(a[field], b[field]))
  )
}

/**
 * Gives a copy of a text on a path its component's letters along with the characters or style a
 * sync brings it. New text clears the path it was laid out on unless its letters come with it, and
 * only the edit of the component lays them out. A copy with words, style, or size of its own has
 * letters of its own, which the component's would not fit. The canvas draws the copy's own stroke
 * from its letters, as it does after an edit, rather than from outlines saved for other ones.
 */
export function followPathLettering(
  updates: Partial<SceneNode>,
  copy: SceneNode,
  source: SceneNode
): void {
  if (source.type !== 'TEXT' || !source.textPathData || !source.derivedTextGlyphs) return
  if (!letteredAlike({ ...copy, ...updates }, source)) return
  if (copy.textPathData && letteredAlike(copy, source)) return
  updates.textPathData = structuredClone(source.textPathData)
  updates.textPathBox = source.textPathBox ? { ...source.textPathBox } : null
  updates.derivedTextGlyphs = copyDerivedGlyphs(source.derivedTextGlyphs)
  updates.strokeGeometry = []
}
