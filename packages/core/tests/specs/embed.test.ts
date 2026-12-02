import { describe, expect, test } from 'bun:test'

import { createSpecNode, readSpecMarkdown, renderSpecMarkdown } from '@open-pencil/core/specs'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'
import { makeSceneGraph } from '@open-pencil/test-support/scene'

/** A graph with a 200 × 100 card of one rectangle on its page, and a spec beside it. */
function cardAndSpec() {
  const graph = makeSceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('FRAME', page, { name: 'Card', x: 900, width: 200, height: 100 })
  graph.createNode('RECTANGLE', card.id, { name: 'Fill', width: 200, height: 40 })
  const spec = createSpecNode(graph, page)
  return { graph, card, spec }
}

describe('a node block', () => {
  test('holds a copy of the layer it names, its Markdown kept as written', async () => {
    const { graph, card, spec } = cardAndSpec()
    const markdown = `# Card\n\n::node{id="${card.id}"}\n::\n`
    await renderSpecMarkdown(graph, spec.id, markdown)
    const [, embed] = graph.getChildren(spec.id)
    expect(readSpecBlock(embed)?.kind).toBe('node')
    const [copy] = graph.getChildren(embed.id)
    expect(copy).toMatchObject({ type: 'FRAME', name: 'Card', x: 0, y: 0, width: 200 })
    expect(copy.id).not.toBe(card.id)
    expect(graph.getChildren(copy.id).map((child) => child.name)).toEqual(['Fill'])
    expect(embed.height).toBe(100)
    expect(await readSpecMarkdown(graph, spec)).toBe(markdown)
  })

  test('copies a component as a frame and shrinks a layer wider than the page', async () => {
    const { graph, spec } = cardAndSpec()
    const page = graph.getPages()[0].id
    const wide = graph.createNode('COMPONENT', page, { name: 'Banner', width: 2000, height: 400 })
    await renderSpecMarkdown(graph, spec.id, `::node{id="${wide.id}"}\n::\n`)
    const [embed] = graph.getChildren(spec.id)
    const [copy] = graph.getChildren(embed.id)
    expect(copy.type).toBe('FRAME')
    expect(copy.width).toBeLessThan(2000)
    expect(copy.width / copy.height).toBeCloseTo(5)
    expect(embed.height).toBeCloseTo(copy.height)
  })

  test('shows its Markdown when the layer is gone or holds the spec', async () => {
    const { graph, spec } = cardAndSpec()
    const page = graph.getPages()[0].id
    const holder = graph.createNode('FRAME', page, { width: 900, height: 900 })
    graph.insertChildAt(spec.id, holder.id, 0)
    await renderSpecMarkdown(
      graph,
      spec.id,
      `::node{id="${holder.id}"}\n::\n\n::node{id="0:404"}\n::\n`
    )
    expect(
      graph.getChildren(spec.id).map((layer) => [layer.type, readSpecBlock(layer)?.kind])
    ).toEqual([
      ['TEXT', 'node'],
      ['TEXT', 'node']
    ])
  })
})
