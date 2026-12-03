import { describe, expect, test } from 'bun:test'

import { decodeNodeFromYjs, syncEncodedNodeToYMap } from '#collab/node/codec'
import { SPEC_SOURCE_FIELD, writeText } from '#collab/node/text'
import * as Y from 'yjs'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock, withSpecBlock } from '@open-pencil/scene-graph/specs'

function blockLayer(source: string): SceneNode {
  const graph = new SceneGraph()
  const layer = graph.createNode('TEXT', graph.getPages()[0].id, { text: source })
  graph.updateNode(layer.id, { pluginData: withSpecBlock(layer, { kind: 'paragraph', source }) })
  const node = graph.getNode(layer.id)
  if (!node) throw new Error('Missing layer')
  return node
}

/** Two peers of one room, each with the layer's map, joined by exchanging updates. */
function peers(layer: SceneNode) {
  const first = new Y.Doc()
  const map = new Y.Map<unknown>()
  first.getMap<Y.Map<unknown>>('nodes').set(layer.id, map)
  syncEncodedNodeToYMap(layer, map)
  const second = new Y.Doc()
  Y.applyUpdate(second, Y.encodeStateAsUpdate(first))
  const ynode = (doc: Y.Doc) => {
    const found = doc.getMap<Y.Map<unknown>>('nodes').get(layer.id)
    if (!found) throw new Error('Missing layer in the room')
    return found
  }
  const exchange = () => {
    const fromFirst = Y.encodeStateAsUpdate(first, Y.encodeStateVector(second))
    const fromSecond = Y.encodeStateAsUpdate(second, Y.encodeStateVector(first))
    Y.applyUpdate(second, fromFirst)
    Y.applyUpdate(first, fromSecond)
  }
  return { first: ynode(first), second: ynode(second), exchange }
}

describe('spec block text in a room', () => {
  test("is shared as text beside the block's record, which travels without it", () => {
    const layer = blockLayer('Pay now')
    const { first } = peers(layer)
    expect((first.get(SPEC_SOURCE_FIELD) as Y.Text).toString()).toBe('Pay now')
    expect(
      readSpecBlock({ pluginData: first.get('pluginData') as SceneNode['pluginData'] })
    ).toEqual({ kind: 'paragraph', source: '' })
    expect(readSpecBlock({ pluginData: decodeNodeFromYjs(first).pluginData ?? [] })).toEqual({
      kind: 'paragraph',
      source: 'Pay now'
    })
  })

  test('keeps what two peers type into one block at once', () => {
    const layer = blockLayer('Pay now')
    const { first, second, exchange } = peers(layer)
    const edit = (ynode: Y.Map<unknown>, source: string) =>
      syncEncodedNodeToYMap(
        { ...layer, pluginData: withSpecBlock(layer, { kind: 'paragraph', source }) },
        ynode
      )
    edit(first, 'Please pay now')
    edit(second, 'Pay now, today')
    exchange()
    for (const ynode of [first, second]) {
      expect(readSpecBlock({ pluginData: decodeNodeFromYjs(ynode).pluginData ?? [] })?.source).toBe(
        'Please pay now, today'
      )
    }
  })

  test('writes the one stretch that changed', () => {
    const doc = new Y.Doc()
    const text = doc.getText('t')
    text.insert(0, 'abcdef')
    const deltas: unknown[][] = []
    text.observe((event) => deltas.push(event.delta))
    writeText(text, 'abXYef')
    expect(text.toString()).toBe('abXYef')
    expect(deltas).toHaveLength(2)
    expect(deltas.flat()).toEqual(expect.arrayContaining([{ delete: 2 }, { insert: 'XY' }]))
  })

  test('keeps a character outside the ASCII range whole when it changes', () => {
    const doc = new Y.Doc()
    const text = doc.getText('t')
    text.insert(0, 'a\u{1F600}b')
    writeText(text, 'a\u{1F601}b')
    expect(text.toString()).toBe('a\u{1F601}b')
  })
})
