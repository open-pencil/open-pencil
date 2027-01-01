import { describe, expect, test } from 'bun:test'

import { changedFieldsFromYjs, decodeNodeFromYjs, syncEncodedNodeToYMap } from '#collab/node/codec'
import * as Y from 'yjs'

import type { Fill, SceneNode } from '@open-pencil/scene-graph'
import {
  getInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { percentLength, pixelLength } from '@open-pencil/scene-graph/text'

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

  test('gives what a layer holds otherwise than the room, fields back at their default included', () => {
    const own = createDefaultNode(() => 'text:1', 'TEXT')
    own.text = 'Before'
    own.opacity = 0.5
    const shared = createDefaultNode(() => 'text:1', 'TEXT')
    shared.text = 'After'
    shared.derivedTextGlyphs = [
      { commandsBlob: Uint8Array.from([1, 2, 3]), x: 0, y: 12, fontSize: 12 }
    ]
    const ynode = peerLayer(share(new Y.Doc(), [shared]), 'text:1')

    const changes = changedFieldsFromYjs(own, ynode)
    expect(Object.keys(changes ?? {}).sort()).toEqual([
      'derivedTextGlyphs',
      'opacity',
      'text',
      'textPicture'
    ])
    expect({ ...own, ...changes }).toMatchObject(decodeNodeFromYjs(ynode))
    expect(changedFieldsFromYjs({ ...own, ...changes }, ynode)).toBeNull()
    expect(changedFieldsFromYjs(own, ynode, ['opacity'])).not.toHaveProperty('opacity')
  })

  test("copies a changed layer's geometry to its own bytes, however the layer is read", () => {
    const own = createDefaultNode(() => 'vector:1', 'VECTOR')
    const commandsBlob = Uint8Array.from([1, 0, 0, 0, 0, 2, 0, 0, 128, 63])
    const shared: SceneNode = { ...own, fillGeometry: [{ windingRule: 'NONZERO', commandsBlob }] }
    const ynode = peerLayer(share(new Y.Doc(), [shared]), 'vector:1')
    expect(changedFieldsFromYjs(shared, ynode)).toBeNull()

    const held = ynode.get('fillGeometry') as SceneNode['fillGeometry']
    for (const read of [changedFieldsFromYjs(own, ynode), decodeNodeFromYjs(ynode)]) {
      const blob = read?.fillGeometry?.[0]?.commandsBlob
      expect(blob).toEqual(commandsBlob)
      expect(blob?.buffer).not.toBe(held[0]?.commandsBlob.buffer)
      expect(blob?.buffer.byteLength).toBe(commandsBlob.byteLength)
    }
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

  test('reads underline lengths a room saved as plain numbers in pixels', () => {
    const ynode = new Y.Map<unknown>()
    new Y.Doc().getMap<Y.Map<unknown>>('nodes').set('text:1', ynode)
    ynode.set('type', 'TEXT')
    ynode.set('textDecorationThickness', 2)
    ynode.set('textUnderlineOffset', percentLength(25))
    ynode.set('styleRuns', [
      { start: 0, length: 2, style: { textDecorationThickness: 0, textUnderlineOffset: -3 } },
      { start: 2, length: 2, style: { textDecorationThickness: null, fontSize: 20 } }
    ])

    const decoded = decodeNodeFromYjs(ynode)
    expect(decoded.textDecorationThickness).toEqual(pixelLength(2))
    expect(decoded.textUnderlineOffset).toEqual(percentLength(25))
    expect(decoded.styleRuns).toEqual([
      {
        start: 0,
        length: 2,
        style: { textDecorationThickness: pixelLength(0), textUnderlineOffset: pixelLength(-3) }
      },
      { start: 2, length: 2, style: { textDecorationThickness: null, fontSize: 20 } }
    ])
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

describe('instance overrides in a room', () => {
  /** An instance whose owner records `fields` for the layer at path `[layer]`. */
  function instanceWith(layers: Record<string, Record<string, unknown>>): SceneNode {
    const node = createDefaultNode(() => 'inst:1', 'INSTANCE')
    for (const [layer, fields] of Object.entries(layers))
      for (const [field, value] of Object.entries(fields))
        setInstanceOverride(node.instanceOverrides, [layer], field, value)
    return node
  }

  test('keep what two peers override on different layers of one instance at once', () => {
    const room = new Y.Doc()
    const left = share(room, [instanceWith({})])
    const right = new Y.Doc()
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left))

    syncEncodedNodeToYMap(instanceWith({ '1:2': { opacity: 0.5 } }), peerLayer(left, 'inst:1'))
    syncEncodedNodeToYMap(instanceWith({ '1:3': { visible: false } }), peerLayer(right, 'inst:1'))
    Y.applyUpdate(left, Y.encodeStateAsUpdate(right))
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left))

    for (const peer of [left, right]) {
      const { instanceOverrides } = decodeNodeFromYjs(peerLayer(peer, 'inst:1'))
      if (!instanceOverrides) throw new Error('Expected overrides')
      expect(getInstanceOverride(instanceOverrides, ['1:2'], 'opacity')).toBe(0.5)
      expect(getInstanceOverride(instanceOverrides, ['1:3'], 'visible')).toBe(false)
    }
  })

  test('take an override a peer removes out of the room', () => {
    const room = new Y.Doc()
    share(room, [instanceWith({ '1:2': { opacity: 0.5, visible: false } })])
    const ynode = peerLayer(room, 'inst:1')
    syncEncodedNodeToYMap(instanceWith({ '1:2': { visible: false } }), ynode)

    const { instanceOverrides } = decodeNodeFromYjs(ynode)
    if (!instanceOverrides) throw new Error('Expected overrides')
    expect([...(instanceOverrides.layers.get('1:2')?.keys() ?? [])]).toEqual(['visible'])
  })

  test('stay as the room holds them when the caller leaves them out', () => {
    const room = new Y.Doc()
    share(room, [instanceWith({ '1:2': { opacity: 0.5 } })])
    const ynode = peerLayer(room, 'inst:1')
    syncEncodedNodeToYMap(instanceWith({ '1:3': { visible: false } }), ynode, ['instanceOverrides'])

    const { instanceOverrides } = decodeNodeFromYjs(ynode)
    if (!instanceOverrides) throw new Error('Expected overrides')
    expect([...instanceOverrides.layers.keys()]).toEqual(['1:2'])
  })

  test('keep a layer whose id holds the character entries join its path and field with', () => {
    const layer = 'pen\u001fbadge%1F'
    const peer = share(new Y.Doc(), [instanceWith({ [layer]: { opacity: 0.5 } })])

    const { instanceOverrides } = decodeNodeFromYjs(peerLayer(peer, 'inst:1'))
    if (!instanceOverrides) throw new Error('Expected overrides')
    expect([...instanceOverrides.layers.keys()]).toEqual([layer])
    expect(getInstanceOverride(instanceOverrides, [layer], 'opacity')).toBe(0.5)
  })

  test('read underline lengths saved as plain numbers in pixels', () => {
    const styleRuns = [{ start: 0, length: 2, style: { textUnderlineOffset: 4 } }]
    const saved = instanceWith({ '1:2': { textDecorationThickness: 2, styleRuns } })
    const peer = share(new Y.Doc(), [saved])

    const { instanceOverrides } = decodeNodeFromYjs(peerLayer(peer, 'inst:1'))
    if (!instanceOverrides) throw new Error('Expected overrides')
    expect(getInstanceOverride(instanceOverrides, ['1:2'], 'textDecorationThickness')).toEqual(
      pixelLength(2)
    )
    expect(getInstanceOverride(instanceOverrides, ['1:2'], 'styleRuns')).toEqual([
      { start: 0, length: 2, style: { textUnderlineOffset: pixelLength(4) } }
    ])
  })

  test('read a room that holds an instance’s overrides as one value', () => {
    const room = new Y.Doc()
    const ynode = new Y.Map<unknown>()
    room.getMap<Y.Map<unknown>>('nodes').set('inst:1', ynode)
    ynode.set('type', 'INSTANCE')
    ynode.set('instanceOverrides', {
      self: [],
      layers: [['1:2', [['opacity', { defined: true, value: 0.5 }]]]]
    })

    const { instanceOverrides } = decodeNodeFromYjs(ynode)
    if (!instanceOverrides) throw new Error('Expected overrides')
    expect(getInstanceOverride(instanceOverrides, ['1:2'], 'opacity')).toBe(0.5)
  })
})
