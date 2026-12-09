import { describe, expect, test } from 'bun:test'

import { nodeChangeToProps, sceneNodeToKiwi, FigBlobTable } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

const wrapping = { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', itemSpacing: 8 } as const

function serialize(graph: SceneGraph, id: string) {
  const node = graph.getNode(id)
  if (!node) throw new Error('Expected the frame')
  return sceneNodeToKiwi(
    node,
    { sessionID: 1, localID: 1 },
    0,
    { value: 2 },
    graph,
    new FigBlobTable()
  )[0]
}

function created(overrides: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const node = graph.createNode('FRAME', graph.getPages()[0].id, { ...wrapping, ...overrides })
  return { graph, id: node.id }
}

/** A wrapping frame read from a file that stored how its lines spread, as the reader builds it. */
function imported(stackCounterAlignContent: string) {
  const { source, counterAxisAlignContent } = nodeChangeToProps(
    {
      type: 'FRAME',
      guid: { sessionID: 1, localID: 2 },
      stackMode: 'HORIZONTAL',
      stackWrap: 'WRAP',
      stackSpacing: 8,
      stackCounterAlignContent
    } as NodeChange,
    []
  )
  const graph = new SceneGraph()
  const node = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...wrapping,
    counterAxisAlignContent,
    source
  })
  return { graph, id: node.id }
}

const readBack = (change: NodeChange) =>
  nodeChangeToProps({ type: 'FRAME', ...change }, []).counterAxisAlignContent

describe('how wrapped lines spread across the counter axis', () => {
  test('a new frame saves space between and reads it back', () => {
    const { graph, id } = created({ counterAxisAlignContent: 'SPACE_BETWEEN' })
    const change = serialize(graph, id)
    expect(change.stackCounterAlignContent).toBe('SPACE_BETWEEN')
    expect(readBack(change)).toBe('SPACE_BETWEEN')
  })

  test('a new frame with packed lines writes nothing, as before', () => {
    const { graph, id } = created({ counterAxisAlignContent: 'AUTO' })
    expect(serialize(graph, id).stackCounterAlignContent).toBeUndefined()
  })

  test('an imported frame keeps space between through a save', () => {
    const { graph, id } = imported('SPACE_BETWEEN')
    expect(readBack(serialize(graph, id))).toBe('SPACE_BETWEEN')
  })

  test('an edit of an imported frame is saved', () => {
    const { graph, id } = imported('AUTO')
    graph.updateNode(id, { counterAxisAlignContent: 'SPACE_BETWEEN' })
    expect(readBack(serialize(graph, id))).toBe('SPACE_BETWEEN')

    const back = imported('SPACE_BETWEEN')
    back.graph.updateNode(back.id, { counterAxisAlignContent: 'AUTO' })
    expect(readBack(serialize(back.graph, back.id))).toBe('AUTO')
  })
})
