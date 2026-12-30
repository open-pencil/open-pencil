import { afterEach, beforeAll, expect, test } from 'bun:test'

import {
  ASSIGNED_LOOK,
  badgeLook,
  badgeSet,
  DEFAULT_LOOK,
  MAIN_LOOK,
  named
} from '#core-tests/helpers/fig/badge-set'

import { createEditor, type Editor } from '@open-pencil/core'
import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createFigDocumentSession } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { captureClipboardSnapshot } from '#core/editor/clipboard/snapshot'
import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

const editors: Editor[] = []

beforeAll(initCodec)

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

const reopen = async (graph: SceneGraph) =>
  parseFigFile((await exportFigFile(graph)).slice().buffer, { populate: 'all' })

async function openBadges() {
  const graph = await reopen(badgeSet())
  const editor = createEditor({ graph })
  editors.push(editor)
  return { graph, editor }
}

const looks = (graph: SceneGraph) => ({
  main: badgeLook(graph, 'Kind=Fancy'),
  use: badgeLook(graph, 'Default use'),
  assigned: badgeLook(graph, 'Assigned use'),
  nested: badgeLook(graph, 'Nested use')
})

const OPENED = {
  main: MAIN_LOOK,
  use: DEFAULT_LOOK,
  assigned: ASSIGNED_LOOK,
  nested: DEFAULT_LOOK
}

const layerOf = (graph: SceneGraph, holder: string, at: number) =>
  graph.getChildren(named(graph, holder).id)[at]

test('an opened main shows its own content and an instance without values the defaults', async () => {
  const { graph } = await openBadges()
  expect(looks(graph)).toEqual(OPENED)
})

const LATER_EDITS: [string, (editor: Editor, graph: SceneGraph) => void][] = [
  [
    'a recolored main',
    (editor, graph) => {
      for (const at of [0, 1, 2]) {
        editor.updateNodeWithUndo(layerOf(graph, 'Kind=Fancy', at).id, { opacity: 0.9 })
      }
    }
  ],
  [
    'a moved layer of the main',
    (editor, graph) => {
      editor.updateNodeWithUndo(layerOf(graph, 'Kind=Fancy', 0).id, { x: 30 })
    }
  ],
  [
    'typing in the main, undone',
    (editor, graph) => {
      editor.updateNodeWithUndo(layerOf(graph, 'Kind=Fancy', 0).id, { text: 'Typed' })
      editor.flushComponentSync()
      editor.undoAction()
    }
  ],
  [
    'a deleted layer of the main, undone',
    (editor, graph) => {
      editor.select([layerOf(graph, 'Kind=Fancy', 0).id])
      editor.deleteSelected()
      editor.flushComponentSync()
      editor.undoAction()
    }
  ],
  [
    'a switch to the other variant and back',
    (editor, graph) => {
      const use = named(graph, 'Default use').id
      editor.switchInstanceVariant(use, 'Kind', 'Plain')
      editor.switchInstanceVariant(use, 'Kind', 'Fancy')
    }
  ],
  [
    'a switch of the variant, undone',
    (editor, graph) => {
      editor.switchInstanceVariant(named(graph, 'Default use').id, 'Kind', 'Plain')
      editor.undoAction()
    }
  ],
  [
    'a reset of the instances',
    (_, graph) => {
      const api = new FigmaAPI(graph)
      for (const name of ['Default use', 'Assigned use', 'Card use']) {
        const instance = expectDefined(api.getNodeById(named(graph, name).id), name)
        if (instance.type === 'INSTANCE') {
          instance.resetOverrides()
        }
      }
    }
  ]
]

test.each(LATER_EDITS)('nothing else changes after %s', async (_, edit) => {
  const { graph, editor } = await openBadges()
  edit(editor, graph)
  editor.flushComponentSync()
  expect(looks(graph)).toEqual(OPENED)
  expect(badgeLook(await reopen(graph), 'Default use')).toEqual(DEFAULT_LOOK)
})

test('instances without values follow a text typed into the main and a new default', async () => {
  const { graph, editor } = await openBadges()
  const label = layerOf(graph, 'Kind=Fancy', 0)
  editor.startTextEditing(label.id)
  editor.updateNodeWithUndo(label.id, { text: 'Typed' })
  editor.setComponentPropertyDefault(named(graph, 'Badge').id, '40:3', 'true')
  editor.flushComponentSync()
  expect(badgeLook(graph, 'Default use')).toMatchObject({ label: 'Typed', dot: true })
  expect(badgeLook(graph, 'Nested use')).toMatchObject({ label: 'Typed', dot: true })
  expect(badgeLook(graph, 'Assigned use')).toEqual(ASSIGNED_LOOK)
})

test('instances on a page loaded after an edit of the main show the defaults', async () => {
  const bytes = await exportFigFile(badgeSet())
  const session = createFigDocumentSession(bytes.slice().buffer)
  const [first, second] = session.pages
  session.loadPage(first.id)
  const { graph } = session
  const main = named(graph, 'Kind=Fancy')
  graph.updateNode(graph.getChildren(main.id)[0].id, { opacity: 0.9 })
  graph.syncInstances(main.id)
  session.loadPage(second.id)
  expect(looks(graph)).toEqual(OPENED)
})

test.each(['patched', 'whole'] as const)(
  'a file saved again keeps its mains’ content (%s)',
  async (save) => {
    const { graph } = await openBadges()
    if (save === 'whole') {
      releaseFigArchive(graph)
    }
    expect(looks(await reopen(graph))).toEqual(OPENED)
  }
)

const PASTES: [string, (editor: Editor) => Promise<unknown>][] = [
  [
    'Figma’s clipboard',
    async (editor) => {
      const source = badgeSet()
      const html = await buildFigmaClipboardHTML(copiedLayers(source), source)
      return editor.pasteFromHTML(expectDefined(html, 'clipboard'))
    }
  ],
  [
    'an opened document',
    async (editor) => {
      const { graph } = await openBadges()
      return editor.pasteSnapshot(captureClipboardSnapshot(graph, copiedLayers(graph)))
    }
  ]
]

const copiedLayers = (graph: SceneGraph) =>
  ['Badge', 'Default use'].map((name) => named(graph, name))

test.each(PASTES)(
  'a set and its instance pasted from %s look the same after an edit',
  async (_, paste) => {
    const editor = createEditor()
    editors.push(editor)
    await paste(editor)
    const { graph } = editor
    const shown = () => [badgeLook(graph, 'Kind=Fancy'), badgeLook(graph, 'Default use')]
    expect(shown()).toEqual([MAIN_LOOK, DEFAULT_LOOK])
    editor.updateNodeWithUndo(layerOf(graph, 'Kind=Fancy', 0).id, { opacity: 0.9 })
    editor.flushComponentSync()
    expect(shown()).toEqual([MAIN_LOOK, DEFAULT_LOOK])
  }
)

test('scripts and tools do not see what a main’s layer remembers', async () => {
  const { graph } = await openBadges()
  const label = layerOf(graph, 'Kind=Fancy', 0)
  const node = expectDefined(new FigmaAPI(graph).getNodeById(label.id), 'label')
  expect(node.toJSON()).toMatchObject({
    componentPropertyReferences: [{ propertyId: '40:2', field: 'TEXT' }]
  })
  expect(JSON.stringify(node.toJSON())).not.toContain('ownContent')
})

test('an instance of a duplicated variant shows the defaults, also once reopened', async () => {
  const { graph, editor } = await openBadges()
  const duplicate = expectDefined(
    editor.duplicateVariant(named(graph, 'Kind=Fancy').id),
    'duplicate'
  )
  editor.updateNodeWithUndo(duplicate, { name: 'Kind=Copy' })
  graph.createInstance(duplicate, named(graph, 'Uses').id, { name: 'Copy use' })
  const shown = (document: SceneGraph) =>
    ['Kind=Copy', 'Copy use', 'Default use'].map((name) => badgeLook(document, name))
  const expected = [MAIN_LOOK, DEFAULT_LOOK, DEFAULT_LOOK]
  expect(shown(graph)).toEqual(expected)
  editor.updateNodeWithUndo(layerOf(graph, 'Kind=Copy', 0).id, { opacity: 0.9 })
  editor.flushComponentSync()
  expect(shown(graph)).toEqual(expected)
  expect(shown(await reopen(graph))).toEqual(expected)
})

test.each(['Kind=Fancy', 'Default use'])(
  'variables bound in %s show over the defaults through an edit, undo, and redo',
  async (holder) => {
    const { graph, editor } = await openBadges()
    const collection = graph.createCollection('Content')
    const text = graph.createVariable('Text', 'STRING', collection.id, 'Fancy')
    const shown = graph.createVariable('Shown', 'BOOLEAN', collection.id, true)
    const look = () => {
      editor.flushComponentSync()
      return badgeLook(graph, 'Default use')
    }
    editor.bindVariable(layerOf(graph, holder, 0).id, 'text', text.id)
    editor.bindVariable(layerOf(graph, holder, 1).id, 'visible', shown.id)
    for (const at of [0, 1]) {
      editor.updateNodeWithUndo(layerOf(graph, 'Kind=Fancy', at).id, { opacity: 0.9 })
    }
    expect(look()).toEqual(MAIN_LOOK)
    for (let step = 0; step < 4; step++) {
      editor.undoAction()
    }
    expect(look()).toEqual(DEFAULT_LOOK)
    for (let step = 0; step < 4; step++) {
      editor.redoAction()
    }
    expect(look()).toEqual(MAIN_LOOK)
  }
)

test('a variable that hides a layer in an instance shows over a main that shows it', async () => {
  const { graph, editor } = await openBadges()
  const collection = graph.createCollection('Content')
  const hidden = graph.createVariable('Shown', 'BOOLEAN', collection.id, false)
  editor.bindVariable(layerOf(graph, 'Default use', 1).id, 'visible', hidden.id)
  editor.updateNodeWithUndo(layerOf(graph, 'Kind=Fancy', 1).id, { opacity: 0.9 })
  editor.flushComponentSync()
  expect(badgeLook(graph, 'Kind=Fancy')).toMatchObject({ dot: true })
  expect(badgeLook(graph, 'Default use')).toMatchObject({ dot: false })
})

test('an instance’s own variables show over the defaults once reopened and edited', async () => {
  const { graph, editor } = await openBadges()
  const collection = graph.createCollection('Content')
  const text = graph.createVariable('Text', 'STRING', collection.id, 'Bound')
  editor.bindVariable(layerOf(graph, 'Default use', 0).id, 'text', text.id)
  const saved = await reopen(graph)
  const main = named(saved, 'Kind=Fancy')
  saved.updateNode(saved.getChildren(main.id)[0].id, { opacity: 0.9 })
  saved.syncInstances(main.id)
  expect(badgeLook(saved, 'Default use')).toEqual({ ...DEFAULT_LOOK, label: 'Bound' })
})
