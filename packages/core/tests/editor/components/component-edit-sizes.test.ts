import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { cornerRadii } from '@open-pencil/scene-graph/corners'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { interactionTargetIds, type Interaction } from '@open-pencil/scene-graph/interactions'
import { expectDefined } from '@open-pencil/test-support/assert'

import { exportFigFile, parseFigFile } from '#core/io/formats/fig'

const FIXED_ROW = {
  layoutMode: 'HORIZONTAL',
  primaryAxisSizing: 'FIXED',
  counterAxisSizing: 'FIXED'
} as const

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function openEditor(graph: SceneGraph): Editor {
  const editor = createEditor({ graph })
  editors.push(editor)
  return editor
}

function rowPlacedWithWideBadge({ onSecondPage = false } = {}) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const placedOn = onSecondPage ? graph.addPage('Screens').id : pageId
  const badge = (name: string, width: number) =>
    graph.createNode('COMPONENT', pageId, { name, width, height: 20, ...FIXED_ROW })
  const small = badge('Small', 32)
  const wide = badge('Wide', 96)
  const row = graph.createNode('COMPONENT', pageId, {
    name: 'Row',
    width: 300,
    height: 40,
    ...FIXED_ROW
  })
  const dot = graph.createNode('ELLIPSE', row.id, { name: 'Dot', width: 20, height: 20 })
  const template = expectDefined(graph.createInstance(small.id, row.id), 'template')
  graph.createNode('RECTANGLE', row.id, { name: 'Line', width: 10, height: 10, layoutGrow: 1 })
  const placed = expectDefined(graph.createInstance(row.id, placedOn, { name: 'Placed' }), 'placed')
  graph.swapInstanceComponent(graph.getChildren(placed.id)[1].id, wide.id)
  computeAllLayouts(graph)
  const editor = openEditor(graph)
  return { graph, editor, dot, small, wide, template, placed }
}

function widths(graph: SceneGraph, parentId: string): number[] {
  return graph.getChildren(parentId).map(({ width }) => width)
}

function named(graph: SceneGraph, name: string): SceneNode {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    name
  )
}

const linkTo = (id: string, targetId: string): Interaction => ({
  id,
  trigger: { type: 'ON_CLICK' },
  actions: [{ type: 'LINK', navigation: 'NAVIGATE', targetId, transition: null }]
})

function linkNames(graph: SceneGraph, layer: SceneNode): (string | undefined)[] {
  return interactionTargetIds(layer.interactions).map((id) => graph.getNode(id)?.name)
}

beforeAll(initCodec)

describe('an edit of a component whose placed instance shows another badge', () => {
  test('changes no size in the instance, through undo, redo and a save', async () => {
    const { graph, editor, dot, placed } = rowPlacedWithWideBadge()
    const opened = [20, 96, 184]
    expect(widths(graph, placed.id)).toEqual(opened)

    editor.updateNodeWithUndo(dot.id, { opacity: 0.5 })
    await Promise.resolve()
    expect(graph.getChildren(placed.id)[0].opacity).toBe(0.5)
    expect(widths(graph, placed.id)).toEqual(opened)

    const reopened = await parseFigFile(await exportFigFile(graph))
    expect(widths(reopened, named(reopened, 'Placed').id)).toEqual(opened)

    editor.undo.undo()
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual(opened)
    editor.undo.redo()
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual(opened)
  })

  test('keeps the interactions the badge shows and the one the placed row changed', async () => {
    const { graph, editor, dot, small, wide, template, placed } = rowPlacedWithWideBadge()
    const pageId = graph.getPages()[0].id
    const [home, help, news] = ['Home', 'Help', 'News'].map(
      (name) => graph.createNode('FRAME', pageId, { name }).id
    )
    graph.updateNode(small.id, { interactions: [linkTo('90:1', home)] })
    graph.updateNode(wide.id, { interactions: [linkTo('90:2', home), linkTo('90:3', home)] })
    graph.syncInstances(small.id)
    graph.syncInstances(wide.id)
    graph.updateNode(template.id, { interactions: [linkTo('90:1', home), linkTo('90:4', help)] })
    recordInstanceOverride(graph, template.id, ['interactions'])
    const badge = graph.getChildren(placed.id)[1]
    graph.updateNode(badge.id, {
      interactions: [linkTo('90:2', news), linkTo('90:3', home), linkTo('90:4', help)]
    })
    recordInstanceOverride(graph, badge.id, ['interactions'])
    const expectKept = (shown: SceneGraph) => {
      const [, badgeShown] = shown.getChildren(named(shown, 'Placed').id)
      expect(linkNames(shown, badgeShown)).toEqual(['News', 'Home', 'Help'])
      expect(badgeShown.width).toBe(96)
    }

    editor.updateNodeWithUndo(dot.id, { opacity: 0.5 })
    await Promise.resolve()
    expectKept(graph)
    expectKept(await parseFigFile(await exportFigFile(graph)))
    editor.undo.undo()
    await Promise.resolve()
    expectKept(graph)
    editor.undo.redo()
    await Promise.resolve()
    expectKept(graph)

    editor.updateNodeWithUndo(wide.id, { interactions: [linkTo('90:2', home)], width: 120 })
    await Promise.resolve()
    const [, resized] = graph.getChildren(placed.id)
    expect(linkNames(graph, resized)).toEqual(['News', 'Help'])
    expect(resized.width).toBe(120)
  })

  test('brings a resize of the badge it shows, and undoes it', async () => {
    const { graph, editor, wide, placed } = rowPlacedWithWideBadge()

    editor.updateNodeWithUndo(wide.id, { width: 120 })
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual([20, 120, 160])

    editor.undo.undo()
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual([20, 96, 184])
  })

  test.each([
    {
      name: 'once the replaced one is as wide',
      change: ({ editor, small }: ReturnType<typeof rowPlacedWithWideBadge>) =>
        editor.updateNodeWithUndo(small.id, { width: 50 })
    },
    {
      name: 'over a variable of the one it shows',
      change: ({ graph, wide }: ReturnType<typeof rowPlacedWithWideBadge>) => {
        const sizes = graph.createCollection('Sizes')
        graph.bindVariable(wide.id, 'width', graph.createVariable('W', 'FLOAT', sizes.id, 96).id)
      }
    }
  ])('keeps the width the author gave the badge $name', async ({ change }) => {
    const placement = rowPlacedWithWideBadge()
    const { graph, editor, dot, template, placed } = placement
    editor.updateNodeWithUndo(template.id, { width: 50 })
    change(placement)
    editor.updateNodeWithUndo(dot.id, { opacity: 0.5 })
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual([20, 50, 230])

    const reopened = await parseFigFile(await exportFigFile(graph))
    expect(widths(reopened, named(reopened, 'Placed').id)).toEqual([20, 50, 230])
    const again = openEditor(reopened)
    again.updateNodeWithUndo(named(reopened, 'Row').childIds[0], { opacity: 0.25 })
    await Promise.resolve()
    expect(widths(reopened, named(reopened, 'Placed').id)).toEqual([20, 50, 230])
  })

  test('draws one corner the author set on a badge that has them apart, also once reopened', async () => {
    const { graph, editor, dot, small, wide, template, placed } = rowPlacedWithWideBadge()
    editor.updateNodeWithUndo(small.id, { independentCorners: true, topRightRadius: 2 })
    editor.updateNodeWithUndo(wide.id, { cornerRadius: 8 })
    await Promise.resolve()
    const instance = new FigmaAPI(graph).getNodeById(template.id)
    if (instance?.type !== 'INSTANCE') throw new Error('Missing instance')
    instance.topLeftRadius = 3
    expect([...template.instanceOverrides.self.keys()]).toEqual(['topLeftRadius'])

    const radii = (shown: SceneGraph, placedId: string) =>
      cornerRadii(shown.getChildren(placedId)[1])
    for (const opacity of [0.5, 0.4, 0.3]) {
      editor.updateNodeWithUndo(dot.id, { opacity })
      await Promise.resolve()
      expect(radii(graph, placed.id)).toEqual([3, 8, 8, 8])
    }

    const reopened = await parseFigFile(await exportFigFile(graph))
    const again = openEditor(reopened)
    for (const opacity of [0.25, 0.2]) {
      again.updateNodeWithUndo(named(reopened, 'Row').childIds[0], { opacity })
      await Promise.resolve()
      expect(radii(reopened, named(reopened, 'Placed').id)).toEqual([3, 8, 8, 8])
    }
  })

  test('reaches a page opened after it with the sizes that page was saved with', async () => {
    const { graph: saved } = rowPlacedWithWideBadge({ onSecondPage: true })
    const graph = await parseFigFile(await exportFigFile(saved), { populate: 'first-page' })
    const editor = openEditor(graph)
    editor.updateNodeWithUndo(named(graph, 'Row').childIds[0], { opacity: 0.5 })
    await Promise.resolve()

    const unopened = await parseFigFile(await exportFigFile(graph))
    expect(widths(unopened, named(unopened, 'Placed').id)).toEqual([20, 96, 184])

    await editor.switchPage(graph.getPages()[1].id)
    const placed = named(graph, 'Placed')
    editor.updateNodeWithUndo(named(graph, 'Row').childIds[0], { opacity: 0.25 })
    await Promise.resolve()
    expect(graph.getChildren(placed.id)[0].opacity).toBe(0.25)
    expect(widths(graph, placed.id)).toEqual([20, 96, 184])
  })

  test('leaves a pasted copy of the instance as it was, and a detached one', async () => {
    const { graph, editor, dot, wide, placed } = rowPlacedWithWideBadge()
    editor.select([placed.id])
    const { snapshot } = await editor.prepareCopy()
    await editor.pasteSnapshot(expectDefined(snapshot, 'snapshot'))
    const pasted = expectDefined([...editor.state.selectedIds][0], 'pasted')
    expect(pasted).not.toBe(placed.id)
    editor.select([placed.id])
    editor.detachInstance()

    editor.updateNodeWithUndo(dot.id, { opacity: 0.5 })
    await Promise.resolve()
    expect(widths(graph, pasted)).toEqual([20, 96, 184])
    expect(widths(graph, placed.id)).toEqual([20, 96, 184])

    editor.updateNodeWithUndo(wide.id, { width: 120 })
    await Promise.resolve()
    expect(widths(graph, pasted)).toEqual([20, 120, 160])
    expect(widths(graph, placed.id)).toEqual([20, 120, 160])
  })

  test('follows the replaced badge again once the swap is reset', async () => {
    const { graph, editor, dot, small, placed } = rowPlacedWithWideBadge()
    const instance = new FigmaAPI(graph).getNodeById(placed.id)
    if (instance?.type !== 'INSTANCE') throw new Error('Missing instance')
    instance.removeOverrides()
    editor.updateNodeWithUndo(dot.id, { opacity: 0.5 })
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual([20, 32, 248])

    editor.updateNodeWithUndo(small.id, { width: 40 })
    await Promise.resolve()
    expect(widths(graph, placed.id)).toEqual([20, 40, 240])
  })

  test.each(['default', 'own'])('changes no size in a slot showing %s content', async (content) => {
    const { graph, editor, small, wide } = rowPlacedWithWideBadge()
    const page = graph.getPages()[0].id
    const card = graph.createNode('COMPONENT', page, {
      name: 'Card',
      componentPropertyDefinitions: [
        { id: 'card:body', name: 'Body', type: 'SLOT', defaultValue: '' }
      ]
    })
    const title = graph.createNode('RECTANGLE', card.id, { name: 'Title' })
    const body = graph.createNode('FRAME', card.id, {
      name: 'Body',
      componentPropertyReferences: [{ propertyId: 'card:body', field: 'SLOT_CONTENT' }]
    })
    graph.createInstance(small.id, body.id)
    const use = expectDefined(graph.createInstance(card.id, page), 'card instance')
    const slot = graph.getChildren(use.id)[1]
    graph.swapInstanceComponent(slot.childIds[0], wide.id)
    if (content === 'own') editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id, 'Drawn')
    const before = widths(graph, slot.id)
    expect(before[0]).toBe(96)

    editor.updateNodeWithUndo(title.id, { opacity: 0.5 })
    await Promise.resolve()

    expect(widths(graph, graph.getChildren(use.id)[1].id)).toEqual(before)
  })
})

describe('a badge whose width a variable sets, with layers held to its sides', () => {
  function placedBoundBadges() {
    const scene = rowPlacedWithWideBadge()
    const { graph, editor, wide } = scene
    const sizes = graph.createCollection('Sizes')
    const width = graph.createVariable('Badge width', 'FLOAT', sizes.id, 96)
    const held = { y: 4, height: 8, layoutPositioning: 'ABSOLUTE' } as const
    graph.createNode('RECTANGLE', wide.id, {
      ...held,
      name: 'Band',
      x: 10,
      width: 76,
      horizontalConstraint: 'STRETCH'
    })
    graph.createNode('RECTANGLE', wide.id, {
      ...held,
      name: 'Pin',
      x: 80,
      width: 10,
      horizontalConstraint: 'MAX'
    })
    graph.syncInstances(wide.id)
    graph.bindVariable(wide.id, 'width', width.id)
    const direct = expectDefined(
      graph.createInstance(wide.id, graph.getPages()[0].id, { name: 'Direct' }),
      'direct'
    )
    computeAllLayouts(graph)
    const setWidth = (value: number) =>
      editor.updateVariableValue(width.id, sizes.defaultModeId, value)
    return { ...scene, direct, setWidth }
  }

  function badges(graph: SceneGraph) {
    const swapped = graph.getChildren(named(graph, 'Placed').id)[1]
    return [named(graph, 'Wide'), named(graph, 'Direct'), swapped].map((badge) => [
      badge.width,
      ...graph.getChildren(badge.id).map(({ x, width }) => [x, width])
    ])
  }

  const everyBadge = (width: number) =>
    Array.from({ length: 3 }, () => [width, [10, width - 20], [width - 16, 10]])

  test('keeps them placed in every instance through a component edit', async () => {
    const { graph, editor, dot, wide, setWidth } = placedBoundBadges()
    expect(badges(graph)).toEqual(everyBadge(96))

    setWidth(120)
    await Promise.resolve()
    expect(badges(graph)).toEqual(everyBadge(120))
    for (const id of [dot.id, wide.id]) {
      editor.updateNodeWithUndo(id, { opacity: 0.5 })
      await Promise.resolve()
      expect(badges(graph)).toEqual(everyBadge(120))
    }
    expect(badges(await parseFigFile(await exportFigFile(graph)))).toEqual(everyBadge(120))

    const widthAfterUndo = [120, 120, 96]
    for (const width of widthAfterUndo) {
      editor.undo.undo()
      await Promise.resolve()
      expect(badges(graph)).toEqual(everyBadge(width))
    }
    for (const width of [120, 120, 120]) {
      editor.undo.redo()
      await Promise.resolve()
      expect(badges(graph)).toEqual(everyBadge(width))
    }
  })
})
