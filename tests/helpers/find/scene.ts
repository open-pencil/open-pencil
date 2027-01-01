import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

/** Texts down a card, the first with a word across two styles and the last turned. */
export function createTextCard(graph: SceneGraph, pageId: string, name: string, texts: string[]) {
  const card = graph.createNode('FRAME', pageId, {
    name,
    x: 20,
    y: 20,
    width: 320,
    height: 40 + texts.length * 50,
    clipsContent: true,
    fills: [solid(1, 1, 1)]
  })
  const textIds = texts.map(
    (text, index) =>
      graph.createNode('TEXT', card.id, {
        name: `Text ${index + 1}`,
        text,
        x: 24,
        y: 24 + index * 50,
        width: 280,
        height: 28,
        fontSize: 20,
        // Capitals that lengthen the text before the match: ß shows as SS.
        textCase: text.includes('ß') ? 'UPPER' : 'ORIGINAL',
        rotation: index > 1 && index === texts.length - 1 ? 8 : 0,
        styleRuns: index === 0 ? [{ start: 3, length: 5, style: { fontWeight: 700 } }] : []
      }).id
  )
  return { cardId: card.id, textIds }
}
