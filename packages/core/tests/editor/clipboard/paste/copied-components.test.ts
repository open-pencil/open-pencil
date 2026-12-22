import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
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

  test('the Figma form writes a component inside another copied component once', async () => {
    const editor = componentInsideComponent()
    editor.select(['Badge use', 'Panel use'].map((name) => namedId(editor.graph, name)))
    const { html } = await editor.prepareCopy()
    const target = openEditor()

    await target.pasteFromHTML(html)

    expect(firstPageLayers(target.graph)).toEqual(['Badge use', 'Panel use'])
    expect(firstPageLayers(await reopened(target.graph))).toEqual(['Badge use', 'Panel use'])
  })
})
