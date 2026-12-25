import { beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import { boundEndpoint } from '@open-pencil/scene-graph/connectors'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { settleAll, withRoom, type Room } from '#tests/helpers/collab/undo-room'

beforeAll(async () => {
  await initCodec()
})

const BOX = { width: 40, height: 20 }

function layer({ graph }: Room, parentId: string, name: string, props: Partial<SceneNode> = {}) {
  return graph.createNode('RECTANGLE', parentId, { ...BOX, name, ...props }).id
}

function card(room: Room, name = 'Card'): string {
  const { graph, pageId } = room
  const frame = graph.createNode('FRAME', pageId, { name, x: 10, y: 20, width: 100, height: 60 })
  layer(room, frame.id, 'Label')
  layer(room, frame.id, 'Dot', { x: 50 })
  return frame.id
}

async function createComponent({ ann, share }: Room, ids: string[]): Promise<string> {
  await share()
  ann.select(ids)
  ann.createComponentFromSelection()
  return expectDefined([...ann.state.selectedIds][0], 'component')
}

const cardComponent = (room: Room) => createComponent(room, [card(room)])

function childNamed({ graph }: Room, parentId: string, name: string): string {
  return expectDefined(
    graph.getChildren(parentId).find((child) => child.name === name),
    name
  ).id
}

/** Undoes and redoes the maker's last step twice; both people and the saved file must agree. */
async function undoAndRedoTwice({ ann, seen }: Room, undone: string[], redone: string[]) {
  for (let round = 0; round < 2; round++) {
    ann.undoAction()
    expect(await seen()).toEqual({ pages: undone, hidden: [] })
    ann.redoAction()
    expect(await seen()).toEqual({ pages: redone, hidden: [] })
  }
}

const MAKERS: {
  name: string
  make: (room: Room) => Promise<string>
  made: string
  undone: string
}[] = [
  {
    name: 'a frame',
    make: cardComponent,
    made: 'Page 1(Card(Label Dot))',
    undone: 'Page 1(Card(Label Dot))'
  },
  {
    name: 'several layers',
    make: (room) =>
      createComponent(room, [
        layer(room, room.pageId, 'Label'),
        layer(room, room.pageId, 'Dot', { x: 50 })
      ]),
    made: 'Page 1(Component 1(Label Dot))',
    undone: 'Page 1(Label Dot)'
  },
  {
    name: 'a frame, through the plugin API',
    make: async (room) => {
      const frameId = card(room)
      await room.share()
      return room.ann.recordEdit({ label: 'Script' }, () => {
        const figma = new FigmaAPI(room.graph)
        const frame = expectDefined(figma.getNodeById(frameId), 'frame')
        return figma.createComponentFromNode(frame).id
      })
    },
    made: 'Page 1(Card(Label Dot))',
    undone: 'Page 1(Card(Label Dot))'
  }
]

describe('undoing Create component leaves the other person’s instance as a frame', () => {
  test.each(MAKERS)('made from $name', async ({ make, made, undone }) => {
    await withRoom(async (room) => {
      const { ann, ben, graph, screensId, place } = room
      const mainId = await make(room)
      const useId = await place(mainId, screensId)
      ben.updateNodeWithUndo(childNamed(room, useId, 'Dot'), { opacity: 0.5 }, 'Opacity')
      ben.updateNodeWithUndo(useId, { locked: true, visible: false }, 'Hide')
      await settleAll()
      await undoAndRedoTwice(
        room,
        [undone, 'Screens(Use(Label Dot))'],
        [made, 'Screens(Use(Label Dot))']
      )
      const frame = getNodeOrThrow(graph, useId)
      expect(frame).toMatchObject({ type: 'FRAME', locked: true, visible: false, x: 300 })
      expect(getNodeOrThrow(graph, childNamed(room, useId, 'Dot')).opacity).toBe(0.5)
      expect(getNodeOrThrow(graph, mainId).type).toBe('COMPONENT')
      expect(ann.graph.getInstances(mainId)).toEqual([])
    })
  })

  test('nested instances stay instances with their overrides', async () => {
    await withRoom(async (room) => {
      const { ben, graph, screensId, place } = room
      const icon = graph.createNode('COMPONENT', screensId, { name: 'Icon', ...BOX }).id
      layer(room, icon, 'Glyph')
      const frameId = card(room)
      graph.createInstance(icon, frameId, { name: 'Star' })
      const useId = await place(await createComponent(room, [frameId]), screensId)
      const glyph = childNamed(room, childNamed(room, useId, 'Star'), 'Glyph')
      ben.updateNodeWithUndo(glyph, { opacity: 0.5 }, 'Opacity')
      await settleAll()
      const pages = [
        'Page 1(Card(Label Dot Star=Icon(Glyph)))',
        'Screens(Icon(Glyph) Use(Label Dot Star=Icon(Glyph)))'
      ]
      await undoAndRedoTwice(room, pages, pages)
      const kept = childNamed(room, childNamed(room, useId, 'Star'), 'Glyph')
      expect(getNodeOrThrow(graph, kept).opacity).toBe(0.5)
    })
  })

  test('instances of a component holding one keep their link', async () => {
    await withRoom(async (room) => {
      const { ben, screensId, pageId, place } = room
      const mainId = await cardComponent(room)
      await settleAll()
      const panel = ben.graph.createNode('COMPONENT', screensId, { name: 'Panel', ...BOX }).id
      await place(mainId, panel, 'Inner')
      await place(panel, pageId, 'Outer')
      const pages = [
        'Page 1(Card(Label Dot) Outer=Panel(Inner(Label Dot)))',
        'Screens(Panel(Inner(Label Dot)))'
      ]
      await undoAndRedoTwice(room, pages, pages)
    })
  })

  test('an instance that shows it after a swap inside is detached with it', async () => {
    await withRoom(async (room) => {
      const { ben, graph, screensId, place } = room
      const icon = graph.createNode('COMPONENT', screensId, { name: 'Icon', ...BOX }).id
      const panel = graph.createNode('COMPONENT', screensId, { name: 'Panel', ...BOX }).id
      graph.createInstance(icon, panel, { name: 'Inner' })
      const mainId = await cardComponent(room)
      const outer = await place(panel, screensId, 'Outer')
      ben.graph.swapInstanceComponent(childNamed(room, outer, 'Inner'), mainId)
      await settleAll()
      const pages = [
        'Page 1(Card(Label Dot))',
        'Screens(Icon Panel(Inner=Icon) Outer(Card(Label Dot)))'
      ]
      await undoAndRedoTwice(room, pages, pages)
    })
  })

  test('in a slot', async () => {
    await withRoom(async (room) => {
      const { ben, graph, screensId, place } = room
      const panel = graph.createNode('COMPONENT', screensId, {
        name: 'Panel',
        ...BOX,
        componentPropertyDefinitions: [
          { id: 'slot:1', name: 'Slot', type: 'SLOT', defaultValue: '' }
        ]
      }).id
      graph.createNode('FRAME', panel, {
        name: 'Slot',
        ...BOX,
        componentPropertyReferences: [{ propertyId: 'slot:1', field: 'SLOT_CONTENT' }]
      })
      const mainId = await cardComponent(room)
      const outer = await place(panel, screensId, 'Outer')
      ben.graph.updateNode(outer, { componentPropertyAssignments: { 'slot:1': '' } })
      await place(mainId, childNamed(room, outer, 'Slot'))
      const pages = [
        'Page 1(Card(Label Dot))',
        'Screens(Panel(Slot) Outer=Panel(Slot(Use(Label Dot))))'
      ]
      await undoAndRedoTwice(room, pages, pages)
    })
  })

  test('components made in one step, one used by the other', async () => {
    await withRoom(async (room) => {
      const { ann, graph, screensId, share, place } = room
      const inner = card(room, 'Inner')
      const outer = card(room, 'Outer')
      await share()
      ann.recordEdit({ label: 'Script' }, () => {
        graph.updateNode(inner, { type: 'COMPONENT' })
        graph.updateNode(outer, { type: 'COMPONENT' })
        graph.createInstance(inner, outer, { name: 'Nested' })
      })
      await place(outer, screensId)
      const screens = 'Screens(Use(Label Dot Nested(Label Dot)))'
      await undoAndRedoTwice(
        room,
        ['Page 1(Inner(Label Dot) Outer(Label Dot))', screens],
        ['Page 1(Inner(Label Dot) Outer(Label Dot Nested=Inner(Label Dot)))', screens]
      )
    })
  })

  test('only once the set made from it is undone too', async () => {
    await withRoom(async (room) => {
      const { ann, graph, screensId, seen, place } = room
      const first = await createComponent(room, [card(room, 'First')])
      const second = await createComponent(room, [card(room, 'Second')])
      ann.select([first, second])
      ann.createComponentSetFromComponents()
      const useId = await place(second, screensId)
      ann.undoAction()
      expect((await seen()).pages[1]).toMatch(/^Screens\(Use=/)
      ann.undoAction()
      expect((await seen()).pages[1]).toBe('Screens(Use(Label Dot))')
      ann.redoAction()
      ann.redoAction()
      expect((await seen()).pages[1]).toBe('Screens(Use(Label Dot))')
      expect(getNodeOrThrow(graph, useId).type).toBe('FRAME')
    })
  })

  test('a connector to it keeps its target', async () => {
    await withRoom(async (room) => {
      const { ann, ben, graph, screensId, place } = room
      const useId = await place(await cardComponent(room), screensId)
      const from = ben.graph.createNode('RECTANGLE', screensId, { name: 'From', ...BOX }).id
      const line = ben.graph.createNode('CONNECTOR', screensId, {
        connectorStart: boundEndpoint(from),
        connectorEnd: boundEndpoint(useId)
      }).id
      await settleAll()
      ann.undoAction()
      await settleAll()
      for (const { graph: seenBy } of [ann, ben]) {
        expect(getNodeOrThrow(seenBy, line).connectorEnd).toMatchObject({ nodeId: useId })
        expect(getNodeOrThrow(seenBy, useId).type).toBe('FRAME')
      }
      expect(graph.getNode(useId)?.childIds).toEqual(ben.graph.getNode(useId)?.childIds)
    })
  })
})

describe('the other person’s own history after that', () => {
  const FRAME = 'Page 1(Card(Label Dot))'
  const withFrame = [FRAME, 'Screens(Use(Label Dot))']

  test('undoing the placement takes the frame away, redo brings a frame', async () => {
    await withRoom(async (room) => {
      const { ann, ben, screensId, seen, place } = room
      await place(await cardComponent(room), screensId)
      ann.undoAction()
      await settleAll()
      for (let round = 0; round < 2; round++) {
        ben.undoAction()
        expect((await seen()).pages).toEqual([FRAME, 'Screens'])
        ben.redoAction()
        expect((await seen()).pages).toEqual(withFrame)
      }
    })
  })

  const DETACHES: [string, (room: Room, useId: string) => void][] = [
    ['undo', ({ ann }) => ann.undoAction()],
    [
      'hand',
      ({ ann }, useId) => {
        ann.select([useId])
        ann.detachInstance()
      }
    ]
  ]
  test.each(DETACHES)(
    'a layer moved into the frame detached by %s stays when the placement is undone',
    async (_name, detach) => {
      await withRoom(async (room) => {
        const { ann, ben, graph, screensId, share, seen, place } = room
        const keep = layer(room, screensId, 'Label', { x: 600 })
        await share()
        const useId = await place(await cardComponent(room), screensId)
        detach(room, useId)
        await settleAll()
        const own = childNamed(room, useId, 'Label')
        ann.recordEdit({ label: 'Move in' }, () => {
          graph.deleteNode(own)
          graph.reparentNode(keep, useId)
        })
        await settleAll()
        const { x } = graph.getAbsolutePosition(keep)
        ben.undoAction()
        expect((await seen()).pages[1]).toBe('Screens(Label)')
        expect(graph.getChildren(screensId).map(({ id }) => id)).toEqual([keep])
        expect(graph.getAbsolutePosition(keep).x).toBe(x)
      })
    }
  )

  test('an edit of the frame stays through redo and can be undone', async () => {
    await withRoom(async (room) => {
      const { ann, ben, graph, screensId, seen, place } = room
      const useId = await place(await cardComponent(room), screensId)
      ann.undoAction()
      await settleAll()
      const dot = childNamed(room, useId, 'Dot')
      ben.updateNodeWithUndo(dot, { opacity: 0.5 }, 'Opacity')
      await settleAll()
      ann.redoAction()
      expect((await seen()).pages).toEqual(withFrame)
      expect(getNodeOrThrow(graph, dot).opacity).toBe(0.5)
      ben.undoAction()
      expect((await seen()).pages).toEqual(withFrame)
      expect(getNodeOrThrow(graph, dot).opacity).toBe(1)
    })
  })

  const EARLIER: [string, (room: Room, mainId: string) => Promise<void>][] = [
    [
      'a swap to it',
      async ({ ben, graph, screensId, share, place }, mainId) => {
        const old = graph.createNode('COMPONENT', screensId, { name: 'Old', ...BOX }).id
        await share()
        const useId = await place(old, screensId)
        ben.recordEdit({ label: 'Swap' }, () => ben.graph.swapInstanceComponent(useId, mainId))
        ben.graph.updateNode(useId, { name: 'Use' })
      }
    ],
    [
      'a detach from it',
      async ({ ben, screensId, place }, mainId) => {
        ben.select([await place(mainId, screensId)])
        ben.detachInstance()
      }
    ]
  ]
  test.each(EARLIER)('undoing %s leaves the frame', async (_name, edit) => {
    await withRoom(async (room) => {
      const { ann, ben, seen } = room
      await edit(room, await cardComponent(room))
      await settleAll()
      ann.undoAction()
      const { pages } = await seen()
      expect(pages[1]).toContain('Use(Label Dot)')
      for (let round = 0; round < 2; round++) {
        ben.undoAction()
        expect((await seen()).pages).toEqual(pages)
        ben.redoAction()
        expect((await seen()).pages).toEqual(pages)
      }
    })
  })
})

test('one person’s own instance is undone before the component and comes back linked', async () => {
  await withRoom(async (room) => {
    const { ann, graph, screensId, seen } = room
    const mainId = await cardComponent(room)
    ann.recordEdit({ label: 'Place' }, () =>
      graph.createInstance(mainId, screensId, { name: 'Use' })
    )
    const linked = ['Page 1(Card(Label Dot))', 'Screens(Use=Card(Label Dot))']
    for (let round = 0; round < 2; round++) {
      ann.undoAction()
      ann.undoAction()
      expect((await seen()).pages).toEqual(['Page 1(Card(Label Dot))', 'Screens'])
      ann.redoAction()
      ann.redoAction()
      expect((await seen()).pages).toEqual(linked)
    }
  })
})

test('undoing a group made inside a component leaves its instances alone', async () => {
  await withRoom(async (room) => {
    const { ann, graph, screensId, seen, place } = room
    const mainId = await cardComponent(room)
    const useId = await place(mainId, screensId)
    ann.select([childNamed(room, mainId, 'Label'), childNamed(room, mainId, 'Dot')])
    ann.groupSelected()
    await settleAll()
    ann.undoAction()
    expect((await seen()).pages[1]).toBe('Screens(Use=Card(Label Dot))')
    expect(getNodeOrThrow(graph, useId).type).toBe('INSTANCE')
  })
})

test('two undos at once by one person leave an instance around the component alone', async () => {
  await withRoom(async (room) => {
    const { ann, graph, screensId, share, seen } = room
    const panel = graph.createNode('COMPONENT', screensId, { name: 'Panel', ...BOX }).id
    graph.createInstance(panel, screensId, { name: 'Outer' })
    await share()
    const mainId = await cardComponent(room)
    ann.recordEdit({ label: 'Place' }, () => graph.createInstance(mainId, panel, { name: 'Inner' }))
    await settleAll()
    ann.undoAction()
    ann.undoAction()
    expect((await seen()).pages[1]).toBe('Screens(Panel Outer=Panel)')
  })
})
