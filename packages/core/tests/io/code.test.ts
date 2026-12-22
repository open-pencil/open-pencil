import { describe, expect, test } from 'bun:test'

import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'

import { SceneGraph } from '@open-pencil/scene-graph'

import { layerCode } from '#core/io/code'

type Node = DefaultTreeAdapterTypes.Node

/** The tag names of every element in `html`, depth first. */
function tagNames(html: string): string[] {
  const visit = (node: Node): string[] => [
    ...('tagName' in node ? [node.tagName] : []),
    ...('childNodes' in node ? node.childNodes.flatMap(visit) : [])
  ]
  return visit(parseFragment(html))
}

describe('layer code as one HTML page', () => {
  test('keeps a font name that closes the stylesheet inside it', async () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
    graph.createNode('TEXT', frame.id, {
      text: 'Hi',
      fontFamily: 'Evil</style><script>alert(1)</script>',
      width: 100,
      height: 20
    })
    const [page] = await layerCode(graph, [frame.id], { framework: 'html', styling: 'css' })
    const tags = tagNames(String(page?.content))
    expect(tags).toContain('style')
    expect(tags).not.toContain('script')
  })
})
