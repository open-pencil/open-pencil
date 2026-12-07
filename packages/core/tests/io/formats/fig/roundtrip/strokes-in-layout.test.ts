import { beforeAll, describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode, type Stroke } from '@open-pencil/scene-graph'

beforeAll(async () => {
  await initCodec()
})

const HAIRLINE: Stroke = {
  type: 'SOLID',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  weight: 1,
  align: 'INSIDE'
}

function card(graph: SceneGraph, name: string, strokesIncludedInLayout: boolean): SceneNode {
  const node = graph.createNode('FRAME', graph.getPages()[0].id, {
    name,
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    width: 240,
    itemSpacing: 4,
    paddingTop: 17,
    paddingRight: 20,
    paddingBottom: 17,
    paddingLeft: 20,
    strokes: [HAIRLINE],
    strokesIncludedInLayout
  })
  for (const row of ['a', 'b', 'c']) {
    graph.createNode('RECTANGLE', node.id, {
      name: `${name}-${row}`,
      width: 50,
      height: 20,
      layoutAlignSelf: 'STRETCH'
    })
  }
  return node
}

async function reopen(graph: SceneGraph): Promise<SceneGraph> {
  computeAllLayouts(graph)
  return parseFigFile((await exportFigFile(graph)).slice().buffer)
}

function byName(graph: SceneGraph, name: string): SceneNode {
  const node = [...graph.getAllNodes()].find((each) => each.name === name)
  if (!node) {
    throw new Error(`no layer named ${name}`)
  }
  return node
}

describe('strokes included in layout through a .fig archive', () => {
  test('reopens the flag and lays the rows out inside the stroke', async () => {
    const graph = new SceneGraph()
    card(graph, 'included', true)
    card(graph, 'excluded', false)

    const reopened = await reopen(graph)
    computeAllLayouts(reopened)

    expect(byName(reopened, 'included').strokesIncludedInLayout).toBe(true)
    expect(byName(reopened, 'excluded').strokesIncludedInLayout).toBe(false)
    expect(byName(reopened, 'included').height).toBe(104)
    expect(byName(reopened, 'excluded').height).toBe(102)
    expect(['a', 'b', 'c'].map((row) => byName(reopened, `included-${row}`).y)).toEqual([
      18, 42, 66
    ])
    expect(byName(reopened, 'included-a').x).toBe(21)
    expect(byName(reopened, 'included-a').width).toBe(198)
  })

  test('writes the flag back when the reopened file is saved again', async () => {
    const graph = new SceneGraph()
    card(graph, 'included', true)

    const twice = await reopen(await reopen(graph))

    expect(byName(twice, 'included').strokesIncludedInLayout).toBe(true)
  })
})
