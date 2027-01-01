import { describe, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'

async function reopened(graph: SceneGraph) {
  await initCodec()
  const graphAfter = await reopenFig(graph)
  return (name: string) => [...graphAfter.nodes.values()].find((node) => node.name === name)
}

function relativeCard() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const screen = graph.createNode('FRAME', page.id, { name: 'Screen', width: 800, height: 600 })
  const card = graph.createNode('RECTANGLE', screen.id, {
    name: 'Card',
    width: 400,
    height: 150,
    relativeWidth: { percent: 50, basis: 'PARENT' },
    relativeHeight: { percent: 25, basis: 'VIEWPORT' }
  })
  return { graph, card }
}

describe('.fig round trip of relative sizes', () => {
  test('keeps each share beside the size Figma reads as fixed', async () => {
    const { graph } = relativeCard()
    const card = (await reopened(graph))('Card')
    expect(card).toMatchObject({
      width: 400,
      height: 150,
      relativeWidth: { percent: 50, basis: 'PARENT' },
      relativeHeight: { percent: 25, basis: 'VIEWPORT' }
    })
  })
})
