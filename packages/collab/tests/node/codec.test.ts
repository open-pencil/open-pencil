import { describe, expect, test } from 'bun:test'

import { decodeNodeFromYjs, syncEncodedNodeToYMap } from '#collab/node/codec'
import * as Y from 'yjs'

import type { Fill, SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

/** Writes `nodes` into a room and returns a peer's copy of it. */
function share(room: Y.Doc, nodes: readonly SceneNode[]): Y.Doc {
  const ynodes = room.getMap<Y.Map<unknown>>('nodes')
  room.transact(() => {
    for (const node of nodes) {
      const ynode = ynodes.get(node.id) ?? new Y.Map<unknown>()
      if (!ynodes.has(node.id)) ynodes.set(node.id, ynode)
      syncEncodedNodeToYMap(node, ynode)
    }
  })
  const peer = new Y.Doc()
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(room))
  return peer
}

function peerLayer(peer: Y.Doc, id: string): Y.Map<unknown> {
  const ynode = peer.getMap<Y.Map<unknown>>('nodes').get(id)
  if (!ynode) throw new Error(`Expected ${id} in the room`)
  return ynode
}

describe('node codec', () => {
  test('copies a byte array from the room to its own bytes, not the update it arrived in', () => {
    const room = new Y.Doc()
    const commandsBlob = Uint8Array.from([1, 0, 0, 0, 0, 2, 0, 0, 128, 63])
    room.getMap<Y.Map<unknown>>('nodes').set('rect:1', new Y.Map())
    const written = room.getMap<Y.Map<unknown>>('nodes').get('rect:1')
    written?.set('derivedTextGlyphs', [{ commandsBlob, x: 0, y: 12, fontSize: 12 }])
    // Padding makes the update far larger than the path, as a whole document does.
    room.getMap('padding').set('bytes', new Uint8Array(1 << 20))
    const peer = new Y.Doc()
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room))

    const ynode = peer.getMap<Y.Map<unknown>>('nodes').get('rect:1')
    if (!ynode) throw new Error('Expected the layer in the room')
    const [glyph] = decodeNodeFromYjs(ynode).derivedTextGlyphs ?? []

    expect(glyph?.commandsBlob).toEqual(commandsBlob)
    expect(glyph?.commandsBlob.buffer.byteLength).toBe(commandsBlob.byteLength)
  })
  test("keeps a Figma shader paint's reference in either form a peer writes", () => {
    const shader: Fill = {
      type: 'CUSTOM',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true
    }
    const fills: Fill[] = [
      { ...shader, customEffectId: '5:6' },
      { ...shader, customEffectAssetRef: { key: 'abc', version: 'v1' } }
    ]
    const room = new Y.Doc()
    const written = new Y.Map<unknown>()
    room.getMap<Y.Map<unknown>>('nodes').set('rect:1', written)
    written.set('fills', fills)
    const peer = new Y.Doc()
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(room))

    const ynode = peer.getMap<Y.Map<unknown>>('nodes').get('rect:1')
    if (!ynode) {
      throw new Error('Expected the layer in the room')
    }

    expect(decodeNodeFromYjs(ynode).fills).toEqual(fills)
  })

  test('writes only what a layer sets beyond a new layer of its type', () => {
    const rectangle = createDefaultNode(() => 'rect:1', 'RECTANGLE', { name: 'Card', opacity: 0.5 })
    const peer = share(new Y.Doc(), [rectangle])

    const ynode = peerLayer(peer, 'rect:1')
    expect([...ynode.keys()].sort()).toEqual(['id', 'name', 'opacity', 'type'])
    const decoded = decodeNodeFromYjs(ynode)
    expect(decoded.opacity).toBe(0.5)
    expect(decoded.visible).toBe(true)
    expect(decoded.fills).toEqual(createDefaultNode(() => '', 'RECTANGLE').fills)
  })

  test('takes a field set back to its default out of the room, so peers read the default', () => {
    const room = new Y.Doc()
    const rectangle = createDefaultNode(() => 'rect:1', 'RECTANGLE', { opacity: 0.5 })
    share(room, [rectangle])
    const peer = share(room, [{ ...rectangle, opacity: 1 }])

    const ynode = peerLayer(peer, 'rect:1')
    expect(ynode.has('opacity')).toBe(false)
    expect(decodeNodeFromYjs(ynode).opacity).toBe(1)
  })

  test('keeps each glyph outline once, however many glyphs draw it', () => {
    const outline = Uint8Array.from([1, 0, 0, 0, 0, 2, 0, 0, 128, 63])
    const glyph = { commandsBlob: outline, x: 0, y: 12, fontSize: 12 }
    const texts = ['text:1', 'text:2'].map((id) =>
      createDefaultNode(() => id, 'TEXT', {
        text: 'aa',
        derivedTextGlyphs: [glyph, { ...glyph, commandsBlob: Uint8Array.from(outline), x: 7 }]
      })
    )
    const peer = share(new Y.Doc(), texts)

    expect(peer.getMap('glyphs').size).toBe(1)
    const glyphs = decodeNodeFromYjs(peerLayer(peer, 'text:2')).derivedTextGlyphs ?? []
    expect(glyphs.map((each) => [each.x, [...each.commandsBlob]])).toEqual([
      [0, [...outline]],
      [7, [...outline]]
    ])
  })

  test('draws nothing for a shared outline a peer wrote as anything but bytes', () => {
    const room = new Y.Doc()
    const ynode = new Y.Map<unknown>()
    room.getMap<Y.Map<unknown>>('nodes').set('text:1', ynode)
    ynode.set('type', 'TEXT')
    ynode.set('derivedTextGlyphs', [{ outline: 'forged', x: 0, y: 12, fontSize: 12 }])
    room.getMap('glyphs').set('forged', { length: 1_000_000_000 })

    const [glyph] = decodeNodeFromYjs(ynode).derivedTextGlyphs ?? []
    expect(glyph?.commandsBlob).toEqual(new Uint8Array())
  })
})
