import { beforeAll, describe, expect, test } from 'bun:test'

import { expectSameFields, LENIENT, readFieldsWithBoth } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'

import { createFigDocumentSession } from '@open-pencil/fig'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { shownMissingComponentId } from '@open-pencil/scene-graph/instances'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf } from '@open-pencil/test-support/fig/page'

const box = (width: number, height: number, x = 0) => ({
  size: { x: width, y: height },
  transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: 0 }
})

interface SavedOverride {
  guidPath: { guids: GUID[] }
  overriddenSymbolID?: GUID
  opacity?: number
  name?: string
}

const instanceOf = (component: number, symbolOverrides: SavedOverride[]) => ({
  type: 'INSTANCE',
  symbolData: { symbolID: guid(component), symbolOverrides }
})

/**
 * The Badge component holds an Icon instance saved without its component, addressed by its
 * override key, and a label; the Card component holds a Badge, and the second page both.
 */
function recordsWith(overrides: { badge: SavedOverride[]; card: SavedOverride[] }): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT', name: 'Document' },
    { guid: guid(1), type: 'CANVAS', name: 'Components', ...childOf(0, '!') },
    { guid: guid(2), type: 'CANVAS', name: 'Screens', ...childOf(0, '"') },
    { guid: guid(10), type: 'SYMBOL', name: 'Badge', ...box(80, 40), ...childOf(1, '!') },
    {
      guid: guid(11),
      overrideKey: guid(500),
      type: 'INSTANCE',
      name: 'Icon',
      ...box(16, 24, 8),
      ...childOf(10, '!')
    },
    { guid: guid(12), type: 'RECTANGLE', name: 'Label', ...box(40, 12), ...childOf(10, '"') },
    { guid: guid(13), type: 'SYMBOL', name: 'Card', ...box(200, 100), ...childOf(1, '"') },
    {
      guid: guid(14),
      name: 'Badge in card',
      ...instanceOf(10, overrides.badge),
      ...box(80, 40),
      ...childOf(13, '!')
    },
    {
      guid: guid(20),
      name: 'Placed badge',
      ...instanceOf(10, overrides.badge),
      ...box(80, 40),
      ...childOf(2, '!')
    },
    {
      guid: guid(21),
      name: 'Placed card',
      ...instanceOf(13, overrides.card),
      ...box(200, 100),
      ...childOf(2, '"')
    },
    { guid: guid(30), type: 'RECTANGLE', name: 'Footer', ...box(10, 10), ...childOf(2, '#') },
    { guid: guid(40), type: 'SYMBOL', name: 'Star', ...box(16, 24), ...childOf(1, '#') },
    { guid: guid(41), type: 'RECTANGLE', name: 'Point', ...box(4, 4), ...childOf(40, '!') }
  ] as NodeChange[]
}

const at = (...path: number[]) => ({ guidPath: { guids: path.map((id) => guid(id)) } })

/** What OpenPencil saved before copies took ids from their layer paths. */
const SELF_SWAPPED = recordsWith({
  badge: [{ ...at(500), overriddenSymbolID: guid(11), opacity: 0.5, name: 'Dimmed icon' }],
  card: [{ ...at(14, 500), overriddenSymbolID: guid(11) }]
})

async function openedPages(records: NodeChange[]): Promise<SceneGraph> {
  const session = createFigDocumentSession(await figArchiveOf(records), LENIENT)
  for (const page of session.pages) {
    session.loadPage(page.id)
  }
  return session.graph
}

function layerNamed(graph: SceneGraph, name: string): SceneNode {
  const layer = [...graph.getAllNodes()].find((node) => node.name === name)
  if (!layer) {
    throw new Error(`No layer ${name}`)
  }
  return layer
}

beforeAll(initCodec)

describe('an instance swapped for itself by an older save', () => {
  test('opens as an instance without a component, with its box and overrides', async () => {
    const graph = await openedPages(SELF_SWAPPED)
    const shown = (name: string) =>
      graph
        .getChildren(layerNamed(graph, name).id)
        .map(({ type, name: layer, componentId, x, width, height, opacity }) => ({
          type,
          name: layer,
          componentId,
          x,
          width,
          height,
          opacity
        }))
    const icon = { type: 'INSTANCE', componentId: null, x: 8, width: 16, height: 24 } as const
    const label = {
      type: 'RECTANGLE',
      name: 'Label',
      componentId: null,
      x: 0,
      width: 40,
      height: 12,
      opacity: 1
    } as const
    const dimmed = [{ ...icon, name: 'Dimmed icon', opacity: 0.5 }, label]
    expect(shown('Badge')).toEqual([{ ...icon, name: 'Icon', opacity: 1 }, label])
    expect(shown('Placed badge')).toEqual(dimmed)
    const nested = graph.getChildren(layerNamed(graph, 'Placed card').id)
    expect(nested.map((node) => node.name)).toEqual(['Badge in card'])
    expect(graph.getChildren(nested[0].id).map((node) => node.name)).toEqual([
      'Dimmed icon',
      'Label'
    ])
    expect(layerNamed(graph, 'Footer').width).toBe(10)
  })

  test('reads the same in the Rust reader', async () => {
    const archive = new Uint8Array(await figArchiveOf(SELF_SWAPPED))
    expectSameFields(await readFieldsWithBoth(archive))
  })
})

describe('an instance an older save left without its missing component but swapped', () => {
  const swappedTo = (component: number) =>
    recordsWith({
      badge: [{ ...at(500), overriddenSymbolID: guid(component) }],
      card: [{ ...at(14, 500), overriddenSymbolID: guid(component) }]
    })

  test('shows the component it was swapped to', async () => {
    const graph = await openedPages(swappedTo(40))
    const star = layerNamed(graph, 'Star')
    const placed = graph.getChildren(layerNamed(graph, 'Placed badge').id)[0]
    const nested = graph.getChildren(
      graph.getChildren(layerNamed(graph, 'Placed card').id)[0].id
    )[0]
    for (const icon of [placed, nested]) {
      expect(icon.componentId).toBe(star.id)
      expect(graph.getChildren(icon.id).map(({ name }) => name)).toEqual(['Point'])
    }
    expect(layerNamed(graph, 'Icon').componentId).toBeNull()
  })

  test('keeps naming a component the file lacks too', async () => {
    const graph = await openedPages(swappedTo(99))
    const icon = graph.getChildren(layerNamed(graph, 'Placed badge').id)[0]
    expect(icon.componentId).toBeNull()
    expect(shownMissingComponentId(graph, icon)).toEqual(guid(99))
  })

  test('takes no scale from an instance it was swapped to, in either reader', async () => {
    const bigStar = {
      guid: guid(50),
      type: 'INSTANCE',
      name: 'Big star',
      symbolData: { symbolID: guid(40), uniformScaleFactor: 2 },
      ...box(32, 48),
      ...childOf(1, '$')
    } as NodeChange
    expectSameFields(
      await readFieldsWithBoth(new Uint8Array(await figArchiveOf([...swappedTo(50), bigStar])))
    )
  })

  test('reads the same in the Rust reader', async () => {
    for (const component of [40, 99]) {
      const archive = new Uint8Array(await figArchiveOf(swappedTo(component)))
      expectSameFields(await readFieldsWithBoth(archive))
    }
  })
})

test('a swap of a layer that is not an instance still refuses the page', async () => {
  for (const component of [12, 40]) {
    const records = recordsWith({
      badge: [{ ...at(12), overriddenSymbolID: guid(component) }],
      card: []
    })
    await expect(openedPages(records)).rejects.toThrow('Swap target is not an instance')
  }
})
