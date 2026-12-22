import { beforeAll, describe, expect, test } from 'bun:test'

import {
  adjustedIconGeometry,
  box,
  componentsNamed,
  layer,
  LIBRARY_ICON,
  opened,
  record,
  records,
  written
} from '#core-tests/helpers/fig/missing-component'

import { createEditor, type Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf } from '@open-pencil/test-support/fig/page'

const OTHER_ICON = guid(77, 99)
const THIRD_ICON = guid(78, 99)
const STAR = guid(31)
const ICON = guid(11)
const BADGE = guid(10)

const swapAt = (path: GUID[], component: GUID) => ({
  guidPath: { guids: path },
  overriddenSymbolID: component
})

/** The document with the placed badge showing `component` in place of its icon. */
const swappedTo = (component: GUID): NodeChange[] =>
  records.map((change) =>
    change.name === 'Placed badge'
      ? {
          ...change,
          symbolData: { symbolID: BADGE, symbolOverrides: [swapAt([ICON], component)] }
        }
      : change
  )

const swapsOf = (changes: readonly NodeChange[], name: string) =>
  symbolOverridesOf(record(changes, name)).flatMap(({ guidPath, overriddenSymbolID }) =>
    overriddenSymbolID ? [swapAt(guidPath?.guids ?? [], overriddenSymbolID)] : []
  )

const placedIcon = ({ graph }: Editor) => layer(graph, 'Icon', layer(graph, 'Placed badge').id)

function detachBadge({ graph }: Editor): void {
  graph.detachInstance(layer(graph, 'Placed badge').id)
}

const iconsWritten = async ({ graph }: Editor) => componentsNamed(await written(graph), 'Icon')

beforeAll(initCodec)

describe('a nested instance swapped from one missing component to another', () => {
  test('keeps the swap through a full save and another', async () => {
    const saved = await written((await opened(swappedTo(OTHER_ICON))).graph)
    expect(swapsOf(saved, 'Placed badge')).toEqual([swapAt([ICON], OTHER_ICON)])
    const again = await written((await opened(saved)).graph)
    expect(swapsOf(again, 'Placed badge')).toEqual([swapAt([ICON], OTHER_ICON)])
  })

  const adopting: Array<[string, (editor: Editor) => void | Promise<void>]> = [
    ['detaching the instance around it', detachBadge],
    [
      'duplicating it out of its instance',
      (editor) => {
        editor.graph.cloneTree(placedIcon(editor).id, editor.graph.getPages()[0].id)
      }
    ],
    [
      'pasting it in the same document',
      async (editor) => {
        editor.select([placedIcon(editor).id])
        const { snapshot } = await editor.prepareCopy()
        if (!snapshot) {
          throw new Error('No snapshot')
        }
        editor.select([])
        await editor.pasteSnapshot(snapshot)
      }
    ]
  ]
  for (const [edit, apply] of adopting) {
    test(`makes a layer of its own that names the other component after ${edit}`, async () => {
      const editor = await opened(swappedTo(OTHER_ICON))
      await apply(editor)
      expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, OTHER_ICON])
    })

    test(`names its component without a swap after ${edit}`, async () => {
      const editor = await opened()
      await apply(editor)
      expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, LIBRARY_ICON])
    })
  }

  test('keeps it when its component changes and its copy is made again', async () => {
    const editor = await opened(swappedTo(OTHER_ICON))
    const { graph } = editor
    const badge = layer(graph, 'Badge')
    graph.updateNode(layer(graph, 'Icon', badge.id).id, { opacity: 0.4 })
    graph.syncInstances(badge.id)
    graph.deleteNode(placedIcon(editor).id)
    graph.syncInstances(badge.id)
    detachBadge(editor)
    expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, OTHER_ICON])
  })

  test('gives way to a swap to a component of the file until that is undone', async () => {
    const editor = await opened(swappedTo(OTHER_ICON))
    const star = layer(editor.graph, 'Star')
    editor.recordEdit({ label: 'Swap' }, () =>
      editor.graph.swapInstanceComponent(placedIcon(editor).id, star.id, { keepName: true })
    )
    expect(swapsOf(await written(editor.graph), 'Placed badge')).toEqual([swapAt([ICON], STAR)])
    editor.undoAction()
    editor.recordEdit({ label: 'Detach' }, () => detachBadge(editor))
    expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, OTHER_ICON])
    editor.undoAction()
    expect(swapsOf(await written(editor.graph), 'Placed badge')).toEqual([
      swapAt([ICON], OTHER_ICON)
    ])
  })

  test('goes back to its component when its overrides are reset', async () => {
    const editor = await opened(swappedTo(OTHER_ICON))
    const placed = new FigmaAPI(editor.graph).getNodeById(layer(editor.graph, 'Placed badge').id)
    if (placed?.type !== 'INSTANCE') {
      throw new Error('No instance')
    }
    placed.resetOverrides()
    detachBadge(editor)
    expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, LIBRARY_ICON])
  })

  test('comes back when the instance around it shows another component and then its own', async () => {
    const editor = await opened(swappedTo(OTHER_ICON))
    const { graph } = editor
    const placed = layer(graph, 'Placed badge')
    const options = { keepName: true }
    graph.swapInstanceComponent(placed.id, layer(graph, 'Star').id, options)
    graph.swapInstanceComponent(placed.id, layer(graph, 'Badge').id, options)
    detachBadge(editor)
    expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, OTHER_ICON])
  })

  test('is copied with the instance into another document', async () => {
    const editor = await opened(swappedTo(OTHER_ICON))
    editor.select([layer(editor.graph, 'Placed badge').id])
    const { snapshot } = await editor.prepareCopy()
    if (!snapshot) {
      throw new Error('No snapshot')
    }
    const target = createEditor({ graph: new SceneGraph() })
    await target.pasteSnapshot(snapshot)
    detachBadge(target)
    expect(await iconsWritten(target)).toEqual([LIBRARY_ICON, OTHER_ICON])
  })

  test('pastes from the Figma clipboard naming no component', async () => {
    const editor = await opened(swappedTo(OTHER_ICON))
    editor.select([layer(editor.graph, 'Placed badge').id])
    const { html } = await editor.prepareCopy()
    const target = createEditor({ graph: new SceneGraph() })
    await target.pasteFromHTML(html)
    expect(await iconsWritten(target)).toEqual([undefined])
  })

  test('leaves the instance around it an instance in design JSX', async () => {
    const { graph } = await opened(swappedTo(OTHER_ICON))
    expect(sceneNodeToJSX(layer(graph, 'Placed badge').id, graph)).toBe(
      '<Instance name="Placed badge" of="Badge" />'
    )
  })

  test('leaves what was derived for the layers of the other component behind', async () => {
    const adjustedSwapped = records.map((change) =>
      change.name === 'Placed badge'
        ? {
            ...change,
            symbolData: { symbolID: BADGE, symbolOverrides: [swapAt([guid(12)], OTHER_ICON)] }
          }
        : change
    )
    const editor = await opened(adjustedSwapped)
    detachBadge(editor)
    const derived = (await written(editor.graph))
      .filter(({ name }) => name === 'Adjusted icon')
      .map((change) => change.derivedSymbolData)
    expect(derived).toEqual([adjustedIconGeometry, undefined])
  })

  test('is not written where another layer has the GUID', async () => {
    const { graph } = await opened(swappedTo(OTHER_ICON))
    graph.createNodeWithId('99:77', 'RECTANGLE', graph.getPages()[0].id, { name: 'Unrelated' })
    expect(swapsOf(await written(graph), 'Placed badge')).toEqual([])
  })
})

describe('swaps between a missing component and one of the file', () => {
  test('a detached copy names the component of the file it was swapped to', async () => {
    const editor = await opened(swappedTo(STAR))
    const { graph } = editor
    const badge = layer(graph, 'Placed badge')
    graph.updateNode(graph.getChildren(badge.id)[0].id, { name: 'Icon' })
    detachBadge(editor)
    expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, STAR])
  })

  const starInBadge = swappedTo(OTHER_ICON).map((change) =>
    change.name === 'Icon' ? { ...change, symbolData: { symbolID: STAR } } : change
  )

  test('a full save keeps a swap from a component of the file to a missing one', async () => {
    const { graph } = await opened(starInBadge)
    expect(swapsOf(await written(graph), 'Placed badge')).toEqual([swapAt([ICON], OTHER_ICON)])
  })

  test('a detached copy names the missing component it was swapped to', async () => {
    const editor = await opened(starInBadge)
    detachBadge(editor)
    expect(await iconsWritten(editor)).toEqual([STAR, OTHER_ICON])
  })

  const dot = {
    guid: guid(32),
    type: 'RECTANGLE',
    name: 'Dot',
    ...box(4, 4),
    ...childOf(31, '!')
  } as NodeChange

  test('a swap to a missing one comes back with the component around it', async () => {
    const editor = await opened([...starInBadge, dot])
    const { graph } = editor
    const placed = layer(graph, 'Placed badge')
    graph.swapInstanceComponent(placed.id, layer(graph, 'Star').id, { keepName: true })
    graph.swapInstanceComponent(placed.id, layer(graph, 'Badge').id, { keepName: true })
    expect(graph.getChildren(placedIcon(editor).id)).toEqual([])
    expect(swapsOf(await written(graph), 'Placed badge')).toEqual([swapAt([ICON], OTHER_ICON)])
  })

  test('a copy swapped to a missing one gets no layers of the replaced component', async () => {
    const editor = await opened([...starInBadge, dot])
    const { graph } = editor
    const badge = layer(graph, 'Badge')
    graph.updateNode(layer(graph, 'Icon', badge.id).id, { opacity: 0.4 })
    graph.syncInstances(badge.id)
    expect(graph.getChildren(placedIcon(editor).id)).toEqual([])
  })
})

describe('swaps two instances deep', () => {
  const BADGE_IN_CARD = guid(41)
  const card = (placedSwaps: ReturnType<typeof swapAt>[]) =>
    [
      ...records.filter(({ name }) => name !== 'Placed badge'),
      { guid: guid(40), type: 'SYMBOL', name: 'Card', ...box(90, 90), ...childOf(1, '%') },
      {
        guid: BADGE_IN_CARD,
        type: 'INSTANCE',
        name: 'Placed badge',
        symbolData: { symbolID: BADGE, symbolOverrides: [swapAt([ICON], OTHER_ICON)] },
        ...box(80, 40),
        ...childOf(40, '!')
      },
      {
        guid: guid(42),
        type: 'INSTANCE',
        name: 'Placed card',
        symbolData: { symbolID: guid(40), symbolOverrides: placedSwaps },
        ...box(90, 90),
        ...childOf(1, '&')
      }
    ] as NodeChange[]

  const outerSwaps: Array<[string, GUID[], GUID]> = [
    ['the swap its component makes', [], OTHER_ICON],
    ['the swap the outer instance makes', [THIRD_ICON], THIRD_ICON],
    ['its first component where the outer instance swaps it back', [LIBRARY_ICON], LIBRARY_ICON]
  ]
  for (const [shown, components, expected] of outerSwaps) {
    test(`a copy detached twice shows ${shown}`, async () => {
      const swaps = components.map((component) => swapAt([BADGE_IN_CARD, ICON], component))
      const editor = await opened(card(swaps))
      const { graph } = editor
      expect(swapsOf(await written(graph), 'Placed card')).toEqual(swaps)
      const placedCard = layer(graph, 'Placed card').id
      graph.detachInstance(placedCard)
      expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON])
      graph.detachInstance(layer(graph, 'Placed badge', placedCard).id)
      expect(await iconsWritten(editor)).toEqual([LIBRARY_ICON, expected])
    })
  }
})
