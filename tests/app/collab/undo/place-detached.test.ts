import { beforeAll, describe, expect, test } from 'bun:test'

import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { NodeType, SceneNode } from '@open-pencil/scene-graph'
import { boundEndpoint } from '@open-pencil/scene-graph/connectors'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { settleAll, withRoom, type Room } from '#tests/helpers/collab/undo-room'

beforeAll(async () => {
  await initCodec()
})

const BOX = { width: 40, height: 20 }

function add(room: Room, type: NodeType, parentId: string, props: Partial<SceneNode>): string {
  return room.graph.createNode(type, parentId, { ...BOX, ...props }).id
}

const box = (room: Room, parentId: string, name: string, props: Partial<SceneNode> = {}) =>
  add(room, 'RECTANGLE', parentId, { name, ...props })

const childIds = ({ graph }: Room, id: string) => graph.getChildren(id).map((child) => child.id)

const detachByHand = async ({ ann }: Room, useId: string) => {
  ann.select([useId])
  ann.detachInstance()
  await settleAll()
}

/** Ben places the component `build` fills, and Ann detaches his instance. */
async function placeAndDetach(room: Room, build: (mainId: string) => void): Promise<string> {
  const mainId = add(room, 'COMPONENT', room.pageId, { name: 'Main', width: 200, height: 100 })
  build(mainId)
  await room.share()
  const useId = await room.place(mainId, room.screensId)
  await detachByHand(room, useId)
  return useId
}

/** Undoes Ben's placement and returns what is left on his page, which both people agree on. */
async function undoPlacement(room: Room): Promise<string[]> {
  room.ben.undoAction()
  await settleAll()
  expect(childIds({ ...room, graph: room.ben.graph }, room.screensId)).toEqual(
    childIds(room, room.screensId)
  )
  return childIds(room, room.screensId)
}

function duplicate({ ann }: Room, id: string): string {
  ann.select([id])
  ann.duplicateSelected()
  return expectDefined([...ann.state.selectedIds][0], 'duplicate')
}

describe('undoing the placement of an instance detached since keeps', () => {
  test('a changed duplicate of one of its layers', async () => {
    await withRoom(async (room) => {
      const { ann, graph } = room
      const useId = await placeAndDetach(room, (mainId) => box(room, mainId, 'Plate'))
      const twin = duplicate(room, childIds(room, useId)[0])
      ann.updateNodeWithUndo(twin, { opacity: 0.25 }, 'Fade')
      ann.reorderChildWithUndo(twin, useId, 0)
      await settleAll()
      expect(await undoPlacement(room)).toEqual([twin])
      await room.seen()
      expect(getNodeOrThrow(graph, twin).opacity).toBe(0.25)
    })
  })

  test('a layer like several of its own, one of them deleted', async () => {
    await withRoom(async (room) => {
      const { ann, graph } = room
      const useId = await placeAndDetach(room, (mainId) => {
        for (let count = 0; count < 3; count++) {
          box(room, mainId, 'Bar')
        }
      })
      const added = ann.recordEdit({ label: 'Add' }, () => {
        graph.deleteNode(childIds(room, useId)[2])
        const id = box(room, useId, 'Bar', { opacity: 0.5 })
        graph.insertChildAt(id, useId, 0)
        return id
      })
      await settleAll()
      expect(await undoPlacement(room)).toEqual([added])
      await room.seen()
      expect(getNodeOrThrow(graph, added).opacity).toBe(0.5)
    })
  })

  test('one of two equal layers, where it was', async () => {
    await withRoom(async (room) => {
      const { graph, screensId } = room
      const useId = await placeAndDetach(room, (mainId) => box(room, mainId, 'Plate', { x: 30 }))
      const [plate] = childIds(room, useId)
      const twin = duplicate(room, plate)
      graph.updateNode(twin, { x: 30, y: 0 })
      const behind = box(room, screensId, 'Behind')
      const above = box(room, screensId, 'Above')
      graph.insertChildAt(behind, screensId, 0)
      await settleAll()
      const { x, y } = graph.getAbsolutePosition(twin)
      expect(await undoPlacement(room)).toEqual([behind, twin, above])
      await room.seen()
      expect(graph.getAbsolutePosition(twin)).toEqual({ x, y })
    })
  })

  test('a duplicated group with changed contents, whole', async () => {
    await withRoom(async (room) => {
      const { graph } = room
      const useId = await placeAndDetach(room, (mainId) => {
        const row = add(room, 'FRAME', mainId, { name: 'Row' })
        box(room, row, 'Cell')
      })
      const twin = duplicate(room, childIds(room, useId)[0])
      const [cell] = childIds(room, twin)
      graph.updateNode(twin, { x: 0, y: 0 })
      graph.updateNode(cell, { opacity: 0.5 })
      graph.insertChildAt(twin, useId, 0)
      await settleAll()
      expect(await undoPlacement(room)).toEqual([twin])
      await room.seen()
      expect(childIds(room, twin)).toEqual([cell])
    })
  })

  test('a layer put into one of its frames', async () => {
    await withRoom(async (room) => {
      const useId = await placeAndDetach(room, (mainId) => {
        const row = add(room, 'FRAME', mainId, { name: 'Row' })
        box(room, row, 'Cell')
      })
      const own = box(room, childIds(room, useId)[0], 'Cell', { opacity: 0.5 })
      await settleAll()
      expect(await undoPlacement(room)).toEqual([own])
      await room.seen()
    })
  })

  test('a nested instance changed inside, whole and linked', async () => {
    await withRoom(async (room) => {
      const { ann, graph, pageId } = room
      const icon = add(room, 'COMPONENT', pageId, { name: 'Icon' })
      box(room, icon, 'Glyph')
      const useId = await placeAndDetach(room, (mainId) => {
        graph.createInstance(icon, mainId, { name: 'Star' })
        box(room, mainId, 'Label')
      })
      const [star] = childIds(room, useId)
      const [glyph] = childIds(room, star)
      ann.updateNodeWithUndo(glyph, { opacity: 0.5 }, 'Fade')
      await settleAll()
      expect(await undoPlacement(room)).toEqual([star])
      await room.seen()
      expect(getNodeOrThrow(graph, star).componentId).toBe(icon)
      expect(getNodeOrThrow(graph, glyph).opacity).toBe(0.5)
    })
  })
})

const ORDINARY: [string, (room: Room, mainId: string) => void][] = [
  [
    'looks of every kind',
    (room, mainId) => {
      const color = { r: 1, g: 0, b: 0, a: 1 }
      const row = add(room, 'FRAME', mainId, { name: 'Row', layoutMode: 'HORIZONTAL' })
      add(room, 'TEXT', row, {
        name: 'Title',
        text: 'Go on',
        styleRuns: [{ start: 0, length: 2, style: { fontWeight: 700 } }]
      })
      add(room, 'ELLIPSE', row, {
        name: 'Dot',
        fills: [{ type: 'SOLID', color, opacity: 1, visible: true }]
      })
      box(room, row, 'Plate', {
        cornerRadius: 4,
        effects: [
          {
            type: 'DROP_SHADOW',
            color,
            offset: { x: 0, y: 2 },
            radius: 4,
            spread: 0,
            visible: true
          }
        ],
        pluginData: [{ pluginId: 'sample', key: 'note', value: 'kept' }]
      })
    }
  ],
  [
    'a nested instance the component overrides',
    (room, mainId) => {
      const { ann, graph, pageId } = room
      const icon = add(room, 'COMPONENT', pageId, { name: 'Icon' })
      box(room, icon, 'Glyph')
      const badge = add(room, 'COMPONENT', pageId, { name: 'Badge' })
      const inner = graph.createInstance(icon, badge, { name: 'Star' })
      const [glyph] = childIds(room, expectDefined(inner, 'inner').id)
      ann.updateNodeWithUndo(glyph, { opacity: 0.5 }, 'Fade')
      const outer = expectDefined(graph.createInstance(badge, mainId, { name: 'Mark' }), 'outer')
      const [star] = childIds(room, outer.id)
      ann.updateNodeWithUndo(childIds(room, star)[0], { visible: false }, 'Hide')
    }
  ],
  [
    'component properties and a slot',
    (room, mainId) => {
      room.graph.updateNode(mainId, {
        componentPropertyDefinitions: [
          { id: 'main:body', name: 'Body', type: 'SLOT', defaultValue: '' },
          { id: 'main:shown', name: 'Shown', type: 'BOOLEAN', defaultValue: 'true' }
        ]
      })
      const body = add(room, 'FRAME', mainId, {
        name: 'Body',
        componentPropertyReferences: [{ propertyId: 'main:body', field: 'SLOT_CONTENT' }]
      })
      box(room, body, 'Lamp')
      box(room, mainId, 'Dot', {
        componentPropertyReferences: [{ propertyId: 'main:shown', field: 'VISIBLE' }]
      })
    }
  ],
  [
    'a connector between its layers',
    (room, mainId) => {
      const from = box(room, mainId, 'From')
      const to = box(room, mainId, 'To', { x: 120, y: 60 })
      add(room, 'CONNECTOR', mainId, {
        name: 'Line',
        connectorStart: boundEndpoint(from),
        connectorEnd: boundEndpoint(to)
      })
    }
  ]
]

test.each(ORDINARY)(
  'undoing the placement of an instance detached since leaves nothing: %s',
  async (_name, build) => {
    await withRoom(async (room) => {
      const useId = await placeAndDetach(room, (mainId) => build(room, mainId))
      expect(childIds(room, useId).length).toBeGreaterThan(0)
      expect(await undoPlacement(room)).toEqual([])
      room.ben.redoAction()
      await settleAll()
      expect(childIds(room, room.screensId)).toEqual([useId])
      expect(getNodeOrThrow(room.graph, useId).type).toBe('INSTANCE')
      expect(await undoPlacement(room)).toEqual([])
    })
  }
)

test('text measured since does not count as changed', async () => {
  await withRoom(async (room) => {
    const useId = await placeAndDetach(room, (mainId) => {
      add(room, 'TEXT', mainId, { name: 'Title', text: 'Go on' })
    })
    room.graph.updateNode(childIds(room, useId)[0], { derivedTextHeight: 18 })
    await settleAll()
    expect(await undoPlacement(room)).toEqual([])
  })
})
