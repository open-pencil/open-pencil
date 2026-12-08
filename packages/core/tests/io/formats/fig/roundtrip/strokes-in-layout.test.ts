import { beforeAll, describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { materializeDocument } from '@open-pencil/fig'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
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

function id(localID: number): GUID {
  return { sessionID: 1, localID }
}

function cardWithExcludedCopy(): SceneGraph {
  const document = { sessionID: 0, localID: 0 }
  const page = { sessionID: 0, localID: 1 }
  const records: NodeChange[] = [
    { guid: document, type: 'DOCUMENT', name: 'Document' },
    { guid: page, parentIndex: { guid: document, position: '!' }, type: 'CANVAS', name: 'Page' },
    { guid: id(1), parentIndex: { guid: page, position: '!' }, type: 'SYMBOL', name: 'Card' },
    {
      guid: id(2),
      parentIndex: { guid: id(1), position: '!' },
      type: 'FRAME',
      name: 'Body',
      overrideKey: id(2),
      stackMode: 'VERTICAL',
      bordersTakeSpace: true
    },
    {
      guid: id(3),
      parentIndex: { guid: page, position: '"' },
      type: 'INSTANCE',
      name: 'Card copy',
      symbolData: {
        symbolID: id(1),
        symbolOverrides: [{ guidPath: { guids: [id(2)] }, bordersTakeSpace: false }]
      }
    }
  ]
  return materializeDocument(records).graph
}

function copiedBody(graph: SceneGraph): SceneNode {
  const copy = byName(graph, 'Card copy')
  return graph.getChildren(copy.id)[0]
}

describe('strokes included in layout on a layer of an instance', () => {
  test('keeps the copy own flag when the component syncs', () => {
    const graph = cardWithExcludedCopy()
    const component = byName(graph, 'Card')

    graph.updateNode(component.id, { name: 'Card edited' })
    graph.syncInstances(component.id)

    expect(copiedBody(graph).strokesIncludedInLayout).toBe(false)
  })

  test('writes the copy own flag back to the .fig archive', async () => {
    const reopened = await reopen(cardWithExcludedCopy())

    expect(copiedBody(reopened).strokesIncludedInLayout).toBe(false)
    expect(byName(reopened, 'Body').strokesIncludedInLayout).toBe(true)
  })
})
