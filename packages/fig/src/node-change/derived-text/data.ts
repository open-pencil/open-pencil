import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import { resolveNodeTextDirection } from '@open-pencil/scene-graph/text/direction'

type DerivedTextData = NonNullable<NodeChange['derivedTextData']>

interface DerivedTextDataOptions {
  node: SceneNode
  glyphs: DerivedTextData['glyphs']
  decorations?: DerivedTextData['decorations']
  fontMetaData: DerivedTextData['fontMetaData']
  baselines: DerivedTextData['baselines']
  logicalIndexToCharacterOffsetMap: number[]
}

export function buildDerivedTextData(
  options: DerivedTextDataOptions
): NodeChange['derivedTextData'] {
  return {
    layoutSize: { x: options.node.width, y: options.node.height },
    baselines: options.baselines,
    glyphs: options.glyphs,
    ...(options.decorations ? { decorations: options.decorations } : {}),
    fontMetaData: options.fontMetaData,
    logicalIndexToCharacterOffsetMap: options.logicalIndexToCharacterOffsetMap,
    derivedLines: [{ directionality: resolveNodeTextDirection(options.node) }],
    truncationStartIndex: -1,
    truncatedHeight: -1
  }
}
