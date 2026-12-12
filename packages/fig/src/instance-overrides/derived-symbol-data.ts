import type { InstanceOccurrence } from './occurrence/types'
import type { DerivedSymbolOverride } from './types'

/**
 * Put one saved occurrence-derived record onto its target; a cache, not a claim. The record's
 * values are shared, not copied: an occurrence's values are replaced, never edited in place, and
 * text scaling copies its derived text before changing it (`scale/text.ts`).
 */
export function applyDerivedEntry(target: InstanceOccurrence, entry: DerivedSymbolOverride): void {
  const props = target.properties
  if (entry.derivedTextData) props.derivedTextData = entry.derivedTextData
  if (entry.fontSize !== undefined) props.fontSize = entry.fontSize
  if (entry.lineHeight !== undefined) props.lineHeight = entry.lineHeight
  if (entry.letterSpacing !== undefined) props.letterSpacing = entry.letterSpacing
  if (entry.size) {
    props.size = entry.size
    target.derivedSize = entry.size
  }
  if (entry.transform) {
    props.transform = entry.transform
    // A later size-only record for the same layer keeps this transform, so it stays placed.
    target.derivedPlacement = true
  }
  // These are Kiwi geometry records with blob indexes, not SceneGraph geometry arrays.
  const { fillGeometry, strokeGeometry, vectorData } = entry
  if (fillGeometry) {
    props.fillGeometry = fillGeometry
    if (target.inheritedOutlineScale) target.inheritedOutlineScale.fill = { x: 1, y: 1 }
  }
  if (strokeGeometry) {
    props.strokeGeometry = strokeGeometry
    if (target.inheritedOutlineScale) target.inheritedOutlineScale.stroke = { x: 1, y: 1 }
  }
  if (vectorData) props.vectorData = vectorData
}
