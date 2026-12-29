import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createComponentPropertyId } from '@open-pencil/scene-graph/components'
import { instanceLayerId, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

function openEditor(graph = new SceneGraph()): Editor {
  const editor = createEditor({ graph, getViewportSize: () => ({ width: 800, height: 600 }) })
  editors.push(editor)
  return editor
}

function overrideOpacity(
  { graph }: Editor,
  instanceId: string,
  path: readonly string[],
  opacity: number
) {
  const copyId = instanceLayerId(instanceId, path)
  graph.updateNode(copyId, { opacity })
  recordInstanceOverride(graph, copyId, ['opacity'])
}

function namedId(graph: SceneGraph, name: string): string {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    name
  ).id
}

function componentInFrame(): Editor {
  const editor = openEditor()
  const { graph } = editor
  const board = graph.createNode('FRAME', editor.state.currentPageId, { name: 'Board' })
  const badge = graph.createNode('COMPONENT', board.id, { name: 'Badge' })
  graph.createNode('RECTANGLE', badge.id, { name: 'Plate' })
  graph.createInstance(badge.id, board.id, { name: 'Badge use' })
  return editor
}

function setBesideInstance(): Editor {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const chip = graph.createNode('COMPONENT_SET', page, { name: 'Chip' })
  const small = graph.createNode('COMPONENT', chip.id, { name: 'Size=S' })
  graph.createNode('RECTANGLE', small.id, { name: 'Plate' })
  graph.createInstance(small.id, page, { name: 'Chip use' })
  return editor
}

function variantShowingAnother(): Editor {
  const editor = openEditor()
  const { graph } = editor
  const card = graph.createNode('COMPONENT_SET', editor.state.currentPageId, { name: 'Card' })
  const plain = graph.createNode('COMPONENT', card.id, { name: 'Kind=Plain' })
  const framed = graph.createNode('COMPONENT', card.id, { name: 'Kind=Framed' })
  graph.createInstance(plain.id, framed.id, { name: 'Plain use' })
  return editor
}

function componentInsideComponent(): Editor {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const panel = graph.createNode('COMPONENT', page, { name: 'Panel' })
  const badge = graph.createNode('COMPONENT', panel.id, { name: 'Badge' })
  graph.createNode('RECTANGLE', badge.id, { name: 'Plate' })
  graph.createInstance(badge.id, page, { name: 'Badge use' })
  graph.createInstance(panel.id, page, { name: 'Panel use' })
  return editor
}

function componentBesideInstance(): Editor {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const panel = graph.createNode('COMPONENT', page, { name: 'Panel' })
  graph.createNode('RECTANGLE', panel.id, { name: 'Plate' })
  graph.createInstance(panel.id, page, { name: 'Panel use' })
  return editor
}

function componentAndInstanceInDifferentFrames(): Editor {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const screen = graph.createNode('FRAME', page, { name: 'Screen' })
  const parts = graph.createNode('FRAME', page, { name: 'Parts' })
  const badge = graph.createNode('COMPONENT', parts.id, { name: 'Badge' })
  graph.createInstance(badge.id, screen.id, { name: 'Badge use' })
  return editor
}

async function copyNamed(editor: Editor, names: string[]) {
  editor.select(names.map((name) => namedId(editor.graph, name)))
  return expectDefined((await editor.prepareCopy()).snapshot, 'clipboard snapshot')
}

async function reopened(graph: SceneGraph): Promise<SceneGraph> {
  const bytes = await exportFigFile(graph)
  return parseFigFile(bytes.slice().buffer)
}

function layerNames(graph: SceneGraph, parentId: string): string[] {
  return graph.getChildren(parentId).map((node) => node.name)
}

function firstPageLayers(graph: SceneGraph): string[] {
  return layerNames(graph, expectDefined(graph.getPages()[0], 'page').id)
}

function componentParentOf(graph: SceneGraph, instanceName: string): string | undefined {
  const [page] = graph.getPages()
  const instance = graph.getChildren(page.id).find(({ name }) => name === instanceName)
  const component = graph.getNode(expectDefined(instance?.componentId, instanceName))
  return graph.getNode(expectDefined(component?.parentId, 'component parent'))?.name
}

const SELECTIONS = [
  {
    label: 'a frame holding a component and its instance',
    source: componentInFrame,
    names: ['Board'],
    onPage: ['Board']
  },
  {
    label: 'a component set and an instance',
    source: setBesideInstance,
    names: ['Chip', 'Chip use'],
    onPage: ['Chip', 'Chip use']
  },
  {
    label: 'a set whose variant shows another variant',
    source: variantShowingAnother,
    names: ['Card'],
    onPage: ['Card']
  },
  {
    label: 'a frame showing a component from another selected frame',
    source: componentAndInstanceInDifferentFrames,
    names: ['Screen', 'Parts'],
    onPage: ['Screen', 'Parts']
  },
  {
    label: 'instances of a component and of one inside it',
    source: componentInsideComponent,
    names: ['Badge use', 'Panel use'],
    onPage: ['Panel', 'Badge use', 'Panel use']
  },
  {
    label: 'a layer of a component and an instance of that component',
    source: componentBesideInstance,
    names: ['Plate', 'Panel use'],
    onPage: ['Panel', 'Plate', 'Panel use']
  }
]

describe('pasting components copied inside a selected layer', () => {
  test.each(SELECTIONS)(
    '$label pastes once and opens after a save',
    async ({ source, names, onPage }) => {
      const snapshot = await copyNamed(source(), names)
      const target = openEditor()

      await target.pasteSnapshot(snapshot)

      expect(firstPageLayers(target.graph)).toEqual(onPage)
      expect(firstPageLayers(await reopened(target.graph))).toEqual(onPage)
    }
  )

  test.each(SELECTIONS)(
    '$label survives a cut and paste in place',
    async ({ source, names, onPage }) => {
      const editor = source()
      const snapshot = await copyNamed(editor, names)
      editor.deleteSelected()

      await editor.pasteSnapshot(snapshot)

      expect(firstPageLayers(editor.graph)).toEqual(onPage)
      expect(firstPageLayers(await reopened(editor.graph))).toEqual(onPage)
    }
  )

  test('a pasted instance shows the component pasted with it', async () => {
    const snapshot = await copyNamed(componentInFrame(), ['Board'])
    const target = openEditor()

    await target.pasteSnapshot(snapshot)

    const { graph } = target
    const use = expectDefined(graph.getNode(namedId(graph, 'Badge use')), 'pasted instance')
    const board = namedId(graph, 'Board')
    expect(layerNames(graph, board)).toEqual(['Badge', 'Badge use'])
    expect(graph.getNode(expectDefined(use.componentId, 'component'))?.parentId).toBe(board)
  })

  test.each(SELECTIONS)(
    '$label leaves the page on undo and comes back on redo',
    async ({ source, names, onPage }) => {
      const snapshot = await copyNamed(source(), names)
      const target = openEditor()
      await target.pasteSnapshot(snapshot)

      target.undoAction()

      const page = expectDefined(target.graph.getNode(target.state.currentPageId), 'page')
      expect(page.childIds).toEqual([])
      expect(firstPageLayers(await reopened(target.graph))).toEqual([])

      target.redoAction()

      expect(firstPageLayers(target.graph)).toEqual(onPage)
      expect(firstPageLayers(await reopened(target.graph))).toEqual(onPage)
    }
  )

  test('an instance copied without its component still brings the component', async () => {
    const snapshot = await copyNamed(componentInFrame(), ['Badge use'])
    const target = openEditor()

    await target.pasteSnapshot(snapshot)

    expect(firstPageLayers(await reopened(target.graph))).toEqual(['Badge', 'Badge use'])
  })

  test('a frame copied out of a component shows its own component, not the one left inside', async () => {
    const editor = openEditor()
    const page = editor.state.currentPageId
    const panel = editor.graph.createNode('COMPONENT', page, { name: 'Panel' })
    const row = editor.graph.createNode('FRAME', panel.id, { name: 'Row' })
    const badge = editor.graph.createNode('COMPONENT', row.id, { name: 'Badge' })
    editor.graph.createInstance(badge.id, row.id, { name: 'Badge use' })
    editor.graph.createInstance(panel.id, page, { name: 'Panel use' })
    const snapshot = await copyNamed(editor, ['Row', 'Panel use'])
    const target = openEditor()

    await target.pasteSnapshot(snapshot)

    const { graph } = target
    const [pastedPanel, copiedRow] = graph.getChildren(target.state.currentPageId)
    const [rowInPanel] = graph.getChildren(pastedPanel.id)
    for (const pastedRow of [copiedRow, rowInPanel]) {
      const [component, instance] = graph.getChildren(pastedRow.id)
      expect(component.name).toBe('Badge')
      expect(instance.componentId).toBe(component.id)
    }
  })

  test('a component deleted from its still present parent after the copy comes back', async () => {
    const editor = componentInsideComponent()
    const { graph } = editor
    const snapshot = await copyNamed(editor, ['Badge use', 'Panel use'])
    editor.deleteSelected()
    editor.select([namedId(graph, 'Badge')])
    editor.deleteSelected()

    await editor.pasteSnapshot(snapshot)

    expect(firstPageLayers(graph)).toEqual(['Panel', 'Badge', 'Badge use', 'Panel use'])
    const use = expectDefined(graph.getNode(namedId(graph, 'Badge use')), 'pasted instance')
    expect(use.componentId).toBe(namedId(graph, 'Badge'))
  })

  test.each(
    [
      ['Badge', 'Panel use', 'Badge use'],
      ['Badge use', 'Panel use', 'Badge'],
      ['Panel use', 'Badge', 'Badge use']
    ].flatMap((names) => [
      { names, target: 'a new document', cut: false },
      { names, target: 'its own document after a cut', cut: true }
    ])
  )('$names pasted into $target link the instance to the selected component', async (row) => {
    const source = componentInsideComponent()
    const snapshot = await copyNamed(source, row.names)
    if (row.cut) {
      source.deleteSelected()
      source.select([namedId(source.graph, 'Panel')])
      source.deleteSelected()
    }
    const target = row.cut ? source : openEditor()

    await target.pasteSnapshot(snapshot)

    const once = await reopened(target.graph)
    for (const graph of [target.graph, once, await reopened(once)]) {
      expect(componentParentOf(graph, 'Badge use')).toBe('Page 1')
      expect(componentParentOf(graph, 'Panel use')).toBe('Page 1')
    }
  })

  test('an instance keeps its overrides when a component inside its own component is selected too', async () => {
    const source = openEditor()
    const page = source.state.currentPageId
    const panel = source.graph.createNode('COMPONENT', page, { name: 'Panel' })
    const badge = source.graph.createNode('COMPONENT', panel.id, { name: 'Badge' })
    const plate = source.graph.createNode('RECTANGLE', badge.id, { name: 'Plate' })
    const inner = expectDefined(source.graph.createInstance(badge.id, panel.id, { name: 'Inner' }))
    const panelUse = expectDefined(
      source.graph.createInstance(panel.id, page, { name: 'Panel use' })
    )
    overrideOpacity(source, panelUse.id, [plate.id], 0.4)
    overrideOpacity(source, panelUse.id, [inner.id, plate.id], 0.6)
    const snapshot = await copyNamed(source, ['Badge', 'Panel use'])
    const { graph, ...target } = openEditor()

    await target.pasteSnapshot(snapshot)

    const pastedPanel = expectDefined(
      graph.getChildren(target.state.currentPageId).find(({ name }) => name === 'Panel')
    )
    const ownBadge = expectDefined(graph.getChildren(pastedPanel.id)[0])
    const pastedUse = namedId(graph, 'Panel use')
    expect(graph.getChildren(pastedUse)[1].componentId).toBe(ownBadge.id)
    graph.syncInstances(ownBadge.id)
    graph.syncInstances(pastedPanel.id)
    const [badgeCopy, innerCopy] = graph.getChildren(pastedUse)
    expect(graph.getChildren(badgeCopy.id).map(({ opacity }) => opacity)).toEqual([0.4])
    expect(graph.getChildren(innerCopy.id).map(({ opacity }) => opacity)).toEqual([0.6])
  })

  test('a swapped nested instance keeps its overrides when the component swapped in is selected too', async () => {
    const source = openEditor()
    const page = source.state.currentPageId
    const panel = source.graph.createNode('COMPONENT', page, { name: 'Panel' })
    const badge = source.graph.createNode('COMPONENT', page, { name: 'Badge' })
    const chip = source.graph.createNode('COMPONENT', panel.id, { name: 'Chip' })
    const dot = source.graph.createNode('RECTANGLE', chip.id, { name: 'Dot' })
    const inner = expectDefined(source.graph.createInstance(badge.id, panel.id))
    const panelUse = expectDefined(
      source.graph.createInstance(panel.id, page, { name: 'Panel use' })
    )
    source.graph.swapInstanceComponent(instanceLayerId(panelUse.id, [inner.id]), chip.id)
    overrideOpacity(source, panelUse.id, [inner.id, dot.id], 0.25)
    const snapshot = await copyNamed(source, ['Chip', 'Panel use'])
    const target = openEditor()

    await target.pasteSnapshot(snapshot)

    const { graph } = target
    const pastedChip = expectDefined(
      graph.getChildren(target.state.currentPageId).find(({ name }) => name === 'Chip')
    )
    graph.syncInstances(pastedChip.id)
    for (const saved of [graph, await reopened(graph)]) {
      const swapped = expectDefined(saved.getChildren(namedId(saved, 'Panel use'))[1])
      expect(swapped.componentId).toBe(pastedChip.id)
      expect(saved.getChildren(swapped.id).map(({ opacity }) => opacity)).toEqual([0.25])
    }
  })

  test('an instance in a slot of its own content keeps its component and overrides when that component is selected too', async () => {
    const source = openEditor()
    const page = source.state.currentPageId
    const bodyProperty = createComponentPropertyId()
    const panel = source.graph.createNode('COMPONENT', page, {
      name: 'Panel',
      componentPropertyDefinitions: [
        { id: bodyProperty, name: 'Body', type: 'SLOT', defaultValue: '' }
      ]
    })
    const badge = source.graph.createNode('COMPONENT', panel.id, { name: 'Badge' })
    const plate = source.graph.createNode('RECTANGLE', badge.id, { name: 'Plate' })
    const body = source.graph.createNode('FRAME', panel.id, {
      name: 'Body',
      componentPropertyReferences: [{ propertyId: bodyProperty, field: 'SLOT_CONTENT' }]
    })
    const inner = expectDefined(source.graph.createInstance(badge.id, body.id))
    const panelUse = expectDefined(
      source.graph.createInstance(panel.id, page, { name: 'Panel use' })
    )
    source.createShape('RECTANGLE', 0, 0, 10, 10, instanceLayerId(panelUse.id, [body.id]))
    overrideOpacity(source, panelUse.id, [inner.id, plate.id], 0.5)
    const snapshot = await copyNamed(source, ['Badge', 'Panel use'])
    const target = openEditor()

    await target.pasteSnapshot(snapshot)

    for (const graph of [target.graph, await reopened(target.graph)]) {
      const [ownBadge] = graph.getChildren(namedId(graph, 'Panel'))
      const slot = expectDefined(graph.getChildren(namedId(graph, 'Panel use'))[1])
      const slotted = expectDefined(graph.getChildren(slot.id)[0])
      expect(slotted.componentId).toBe(ownBadge.id)
      expect(graph.getChildren(slotted.id).map(({ opacity }) => opacity)).toEqual([0.5])
    }
  })

  test('an instance links to the selected component still in the document, not to a brought copy', async () => {
    const editor = componentInsideComponent()
    const { graph } = editor
    const page = editor.state.currentPageId
    const badge = namedId(graph, 'Badge')
    const snapshot = await copyNamed(editor, ['Badge', 'Panel use', 'Badge use'])
    graph.reparentNode(badge, page)
    editor.select([namedId(graph, 'Panel use'), namedId(graph, 'Panel')])
    editor.deleteSelected()
    for (const node of [...graph.getAllNodes()].filter(({ name }) => name === 'Panel')) {
      graph.deleteNode(node.id)
    }

    await editor.pasteSnapshot(snapshot)

    const uses = graph.getChildren(page).filter(({ name }) => name === 'Badge use')
    expect(uses.map(({ componentId }) => componentId)).toEqual([badge, badge])
    expect(firstPageLayers(await reopened(graph))).toEqual(firstPageLayers(graph))
  })

  test.each(['Badge', 'Dot'])(
    'an instance of %s, deleted after the copy from a component still in the document, links to the restored one',
    async (deleted) => {
      const editor = openEditor()
      const { graph } = editor
      const page = editor.state.currentPageId
      const panel = graph.createNode('COMPONENT', page, { name: 'Panel' })
      const badge = graph.createNode('COMPONENT', panel.id, { name: 'Badge' })
      const dot = graph.createNode('COMPONENT', badge.id, { name: 'Dot' })
      const plate = graph.createNode('RECTANGLE', dot.id, { name: 'Plate' })
      const use = expectDefined(
        graph.createInstance(namedId(graph, deleted), page, { name: 'Use' })
      )
      overrideOpacity(editor, use.id, [plate.id], 0.5)
      const snapshot = await copyNamed(editor, ['Panel', 'Use'])
      for (const name of ['Use', deleted]) {
        editor.select([namedId(graph, name)])
        editor.deleteSelected()
      }

      for (let paste = 0; paste < 2; paste++) {
        editor.clearSelection()
        await editor.pasteSnapshot(snapshot)
      }

      for (const saved of [graph, await reopened(graph)]) {
        const layers = saved.getChildren(expectDefined(saved.getPages()[0], 'page').id)
        const restored = layers.filter(({ name }) => name === deleted)
        const uses = layers.filter(({ name }) => name === 'Use')
        expect(restored.map(({ type }) => type)).toEqual(['COMPONENT', 'COMPONENT'])
        expect(uses.map(({ componentId }) => componentId)).toEqual(restored.map(({ id }) => id))
        for (const { id } of uses) {
          const pastedPlate = [...saved.getAllNodes()].find(
            (node) => node.name === 'Plate' && saved.isDescendant(node.id, id)
          )
          expect(pastedPlate?.opacity).toBe(0.5)
        }
      }
    }
  )

  test('every pasted tree keeps its edited bound paint until the variable changes in its mode', async () => {
    const editor = openEditor()
    const { graph } = editor
    const collection = graph.createCollection('Theme')
    const dark = expectDefined(graph.createMode(collection.id, 'Dark'), 'dark mode')
    const tone = graph.createVariable('Tone', 'COLOR', collection.id)
    const red = { r: 1, g: 0, b: 0, a: 1 }
    const green = { r: 0, g: 1, b: 0, a: 1 }
    tone.valuesByMode[collection.defaultModeId] = red
    tone.valuesByMode[dark] = { r: 0, g: 0, b: 1, a: 1 }
    const names = ['First', 'Second']
    for (const name of names) {
      const { id } = graph.createNode('RECTANGLE', editor.state.currentPageId, {
        name,
        fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
      })
      editor.bindVariable(id, 'fills/0/color', tone.id)
      const [fill] = expectDefined(graph.getNode(id)).fills
      editor.updateNodeWithUndo(id, { fills: [{ ...fill, opacity: 0.4 }] })
    }
    const snapshot = await copyNamed(editor, names)

    await editor.pasteSnapshot(snapshot)

    const pastedIds = [...editor.state.selectedIds]
    const pastedPaints = () =>
      pastedIds.map((id) => {
        const { name, fills, boundVariables } = expectDefined(graph.getNode(id))
        const [{ color, opacity }] = fills
        return { name, color, opacity, variable: boundVariables['fills/0/color'] }
      })
    const paintsWith = (paint: { color: typeof red; opacity: number }) =>
      names.map((name) => ({ name, ...paint, variable: tone.id }))
    expect(pastedPaints()).toEqual(paintsWith({ color: red, opacity: 0.4 }))

    editor.updateVariableValue(tone.id, dark, { r: 0, g: 1, b: 1, a: 1 })
    expect(pastedPaints()).toEqual(paintsWith({ color: red, opacity: 0.4 }))

    editor.updateVariableValue(tone.id, collection.defaultModeId, green)
    expect(pastedPaints()).toEqual(paintsWith({ color: green, opacity: 1 }))
  })

  test('the Figma form writes a component inside another copied component once', async () => {
    const editor = componentInsideComponent()
    editor.select(['Badge use', 'Panel use'].map((name) => namedId(editor.graph, name)))
    const { html } = await editor.prepareCopy()
    const target = openEditor()

    await target.pasteFromHTML(html)

    expect(firstPageLayers(target.graph)).toEqual(['Badge use', 'Panel use'])
    expect(firstPageLayers(await reopened(target.graph))).toEqual(['Badge use', 'Panel use'])
  })

  test('the Figma form writes a component shown by an instance inside another copied component', async () => {
    const source = openEditor()
    const page = source.state.currentPageId
    const main = source.graph.createNode('COMPONENT', page, { name: 'Main' })
    const part = source.graph.createNode('COMPONENT', main.id, { name: 'Part' })
    source.graph.createNode('RECTANGLE', part.id, { name: 'Plate' })
    const outer = source.graph.createNode('COMPONENT', page, { name: 'Outer' })
    const inner = expectDefined(source.graph.createInstance(main.id, outer.id))
    const shownPart = instanceLayerId(inner.id, [part.id])
    source.graph.createInstance(shownPart, page, { name: 'Part use' })
    source.graph.createInstance(outer.id, page, { name: 'Outer use' })
    source.select(['Part use', 'Outer use'].map((name) => namedId(source.graph, name)))
    const { html } = await source.prepareCopy()
    const target = openEditor()

    await target.pasteFromHTML(html)

    for (const graph of [target.graph, await reopened(target.graph)]) {
      const pasted = expectDefined(graph.getNode(namedId(graph, 'Part use')))
      expect(graph.getNode(expectDefined(pasted.componentId))?.name).toBe('Part')
      expect(graph.getChildren(pasted.id).map(({ name }) => name)).toEqual(['Plate'])
    }
  })

  for (const names of [
    ['Icon', 'Badge use', 'Panel use'],
    ['Panel use', 'Badge use', 'Icon']
  ]) {
    test(`the Figma form shows a copied component inside nested copied ones, copied as ${names.join(', ')}`, async () => {
      const source = componentInsideComponent()
      const { graph } = source
      const icon = graph.createNode('COMPONENT', source.state.currentPageId, { name: 'Icon' })
      graph.createNode('RECTANGLE', icon.id, { name: 'Glyph' })
      graph.createInstance(icon.id, namedId(graph, 'Badge'), { name: 'Icon use' })
      source.select(names.map((name) => namedId(graph, name)))
      const { html } = await source.prepareCopy()
      const target = openEditor()

      await target.pasteFromHTML(html)

      for (const pasted of [target.graph, await reopened(target.graph)]) {
        const [page] = pasted.getPages()
        expect(firstPageLayers(pasted).toSorted()).toEqual(['Badge use', 'Icon', 'Panel use'])
        const shownIn = (name: string) => {
          const instance = pasted.getChildren(page.id).find((node) => node.name === name)
          return pasted.flattenTree(expectDefined(instance, name).id).map(({ node }) => node.name)
        }
        expect(shownIn('Badge use')).toEqual(['Plate', 'Icon use', 'Glyph'])
        expect(shownIn('Panel use')).toEqual(['Badge', 'Plate', 'Icon use', 'Glyph'])
      }
    })
  }
})
