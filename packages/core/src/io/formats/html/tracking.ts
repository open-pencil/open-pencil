import type { CharacterStyleOverride, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { pixelLength, textLengthPixels } from '@open-pencil/scene-graph/text'

import { fontManager } from '#core/text/font/manager'
import { fontTracking } from '#core/text/font/tracking'
import { textFontFace } from '#core/text/requirements/collect'

/** The tracking the face text draws in sets at its size, in pixels; none without a `trak`. */
function trackingPixels(node: SceneNode, style: CharacterStyleOverride = {}): number {
  const face = textFontFace(node, style)
  const data = fontManager.loadedData(face.family, face.style)
  const fontSize = style.fontSize ?? node.fontSize
  return data ? (fontTracking(data, fontSize) ?? 0) * fontSize : 0
}

function trackText(node: SceneNode): void {
  const spacing = node.letterSpacing
  const tracking = trackingPixels(node)
  if (tracking !== 0) {
    node.letterSpacing = pixelLength(textLengthPixels(spacing, node.fontSize) + tracking)
  }
  for (const run of node.styleRuns) {
    const fontSize = run.style.fontSize ?? node.fontSize
    const runTracking = trackingPixels(node, run.style)
    // A run of the text's face and size with no spacing of its own takes the text's, tracking
    // and all; any other is tracked for its own.
    const inherits = run.style.letterSpacing === undefined
    if (inherits && runTracking === tracking && fontSize === node.fontSize) continue
    if (!inherits && runTracking === 0) continue
    const own = textLengthPixels(run.style.letterSpacing ?? spacing, fontSize)
    run.style = { ...run.style, letterSpacing: pixelLength(own + runTracking) }
  }
}

/**
 * Adds to each text's letter spacing the tracking its font's `trak` table sets at its size, as
 * an engine that applies it spaced the page: WebKit on macOS does through CoreText, which tightens
 * SF as it grows. The canvas, as Figma, applies no `trak`, so without it the text would measure
 * up to a few percent off the boxes the page laid out around it. Run once the fonts have loaded.
 */
export function applyFontTracking(graph: SceneGraph, pageIds: readonly string[]): void {
  for (const pageId of pageIds) {
    for (const { node } of graph.flattenTree(pageId)) {
      if (node.type === 'TEXT') trackText(node)
    }
  }
}
