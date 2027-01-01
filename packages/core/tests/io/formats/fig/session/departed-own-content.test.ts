import { afterEach, beforeAll, expect, test } from 'bun:test'

import {
  ASSIGNED_LOOK,
  badgeLook,
  badgeSet,
  DEFAULT_LOOK,
  MAIN_LOOK,
  named
} from '#core-tests/helpers/fig/badge-set'
import {
  createEditorWithRenderer,
  disposeFlattenEditors,
  loadInterRegular
} from '#core-tests/helpers/flatten'

import type { Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createFigDocumentSession } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

beforeAll(async () => {
  await initCodec()
  await loadInterRegular()
})

afterEach(disposeFlattenEditors)

async function open(bytes: Uint8Array, populate: 'all' | 'first-page' = 'all') {
  return parseFigFile(bytes.slice().buffer, { populate })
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

const REMOVALS: [string, (editor: Editor, variant: string) => unknown][] = [
  [
    'deleted',
    (editor, variant) => {
      editor.select([variant])
      editor.deleteSelected()
    }
  ],
  [
    'flattened',
    (editor, variant) => {
      editor.select([variant])
      expect(editor.flattenSelected()).toBeString()
    }
  ],
  ['removed', (editor, variant) => editor.removeVariant(variant)]
]

test.each(REMOVALS)(
  'a used variant %s keeps its own content and its instances the defaults through edits, undo, and redo',
  async (_, remove) => {
    const graph = await open(await exportFigFile(badgeSet()))
    const { editor } = await createEditorWithRenderer({ graph })
    const main = named(graph, 'Kind=Fancy')
    const recolored = () => {
      for (const id of main.childIds) {
        editor.updateNodeWithUndo(id, { opacity: 0.9 })
      }
      editor.flushComponentSync()
      return looks(graph)
    }
    remove(editor, main.id)
    expect(graph.getNode(main.parentId ?? '')?.internalOnly).toBe(true)
    expect(recolored()).toEqual(OPENED)
    for (let step = 0; step < 4; step++) {
      editor.undoAction()
    }
    expect(graph.getNode(main.parentId ?? '')?.name).toBe('Badge')
    expect(recolored()).toEqual(OPENED)
    for (let step = 0; step < 3; step++) {
      editor.undoAction()
    }
    remove(editor, main.id)
    editor.undoAction()
    editor.redoAction()
    expect(recolored()).toEqual(OPENED)
  }
)

test('instances on a page loaded after their variant is deleted show the defaults', async () => {
  const bytes = await exportFigFile(badgeSet())
  const session = createFigDocumentSession(bytes.slice().buffer)
  const [first, second] = session.pages
  session.loadPage(first.id)
  const { graph } = session
  const main = named(graph, 'Kind=Fancy')
  deleteKeepingUsedMainComponents(graph, [main.id])
  session.loadPage(second.id)
  expect(looks(graph)).toEqual(OPENED)
  graph.updateNode(main.childIds[0], { opacity: 0.9 })
  graph.syncInstances(main.id)
  expect(looks(graph)).toEqual(OPENED)
})

const SAVES = (['all', 'first-page'] as const).flatMap((populate) =>
  (['patched', 'whole'] as const).map((save) => [populate, save] as const)
)

test.each(SAVES)(
  'instances of a deleted variant keep the default or their own text and visibility over two saves (%s, %s)',
  async (populate, save) => {
    const graph = await open(await exportFigFile(badgeSet()), populate)
    deleteKeepingUsedMainComponents(graph, [named(graph, 'Kind=Fancy').id])
    if (save === 'whole') {
      releaseFigArchive(graph)
    }
    const reopened = await open(await exportFigFile(graph))
    const main = named(reopened, 'Kind=Fancy')
    reopened.updateNode(main.id, { opacity: 0.9 })
    for (const saved of [reopened, await open(await exportFigFile(reopened))]) {
      const { use, assigned, nested } = looks(saved)
      expect(assigned).toEqual(ASSIGNED_LOOK)
      for (const shown of [use, nested]) {
        expect(shown).toMatchObject({ label: DEFAULT_LOOK.label, dot: DEFAULT_LOOK.dot })
      }
    }
  }
)
