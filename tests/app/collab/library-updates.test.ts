import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { createLibraryRevision, materializeLibraryAsset } from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

import { updateLibraryDefinitionsInPlace } from '@/app/libraries/updates/apply'

import { named, saved, withFileTabs, type FileTab } from '#tests/helpers/collab/file-room'

const LIBRARY = 'design-system'

const revisionOf = (graph: SceneGraph) =>
  createLibraryRevision({ libraryId: LIBRARY, name: 'Design system', graph })

/**
 * A file holding an instance of a library card, relabeled, and an instance of a local component
 * that nests one, with the library's next revision, whose card has one more layer.
 */
async function fileAndUpdate() {
  await initCodec()
  const library = new SceneGraph()
  const card = library.createNode('COMPONENT', library.getPages()[0].id, {
    name: 'Card',
    componentKey: 'card'
  })
  library.createNode('TEXT', card.id, { name: 'Title', text: 'Title' })
  library.createNode('FRAME', card.id, { name: 'Media' })
  const file = new SceneGraph()
  const page = file.getPages()[0]
  const { componentId } = materializeLibraryAsset(file, await revisionOf(library), 'card')
  const placed = expectDefined(
    file.createInstance(componentId, page.id, { name: 'Placed' }),
    'placed card'
  )
  const title = file.getChildren(placed.id)[0]
  file.updateNode(title.id, { text: 'Hello' })
  recordInstanceOverride(file, title.id, ['text'])
  const panel = file.createNode('COMPONENT', page.id, { name: 'Panel' })
  file.createInstance(componentId, panel.id, { name: 'Nested' })
  file.createInstance(panel.id, page.id, { name: 'Outer' })
  const bytes = await exportFigFile(file)
  library.createNode('TEXT', card.id, { name: 'Caption', text: 'Caption' })
  return { bytes, latest: await revisionOf(library) }
}

/** The layers of every copy of the card, by name, with the text the placed one shows. */
function cards(graph: SceneGraph) {
  const layers = (id: string) => graph.getChildren(id).map((layer) => layer.name)
  const placed = expectDefined(named(graph, 'Placed')[0], 'placed card')
  return {
    copies: [placed, ...named(graph, 'Nested')].map((card) => layers(card.id)),
    title: graph.getChildren(placed.id)[0]?.text
  }
}

const BEFORE = ['Title', 'Media']
const AFTER = [...BEFORE, 'Caption']
const showing = (layers: string[]) => ({ copies: [layers, layers, layers], title: 'Hello' })

async function expectShownAndSaved(tabs: FileTab[], layers: string[]) {
  for (const tab of tabs) {
    expect(cards(tab.store.graph)).toEqual(showing(layers))
    expect(cards(await saved(tab))).toEqual(showing(layers))
  }
}

describe('library updates in a room', () => {
  test('a layer an update adds saves for every peer, and for one that opens the file later', async () => {
    const { bytes, latest } = await fileAndUpdate()
    await withFileTabs(bytes, async (open, settle) => {
      const author = await open()
      const peer = await open()
      await updateLibraryDefinitionsInPlace(
        author.store,
        new Map([[LIBRARY, undefined]]),
        'Update library',
        async () => latest
      )
      await settle()
      await expectShownAndSaved([author, peer, await open()], AFTER)

      author.store.undoAction()
      await settle()
      await expectShownAndSaved([author, peer, await open()], BEFORE)

      author.store.redoAction()
      await settle()
      await expectShownAndSaved([author, peer, await open()], AFTER)
    })
  })
})
