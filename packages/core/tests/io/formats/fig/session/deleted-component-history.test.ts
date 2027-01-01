import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { releaseReaderRecovery } from '#core/kiwi/fig/session/document-state'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

async function savedAndOpened(graph: SceneGraph): Promise<SceneGraph> {
  const bytes = await exportFigFile(graph)
  const opened = await parseFigFile(bytes.slice().buffer as ArrayBuffer, { populate: 'all' })
  cleanups.push(() => releaseReaderRecovery(opened))
  return opened
}

function named(graph: SceneGraph, name: string) {
  return expectDefined(
    [...graph.getAllNodes()].find((node) => node.name === name),
    name
  )
}

test('a patched save follows a main component that undo and redo of its delete hide and show', async () => {
  await initCodec()
  const source = new SceneGraph()
  const place = { x: 40, y: 60 }
  const main = source.createNode('COMPONENT', source.getPages()[0].id, { name: 'Button', ...place })
  source.createNode('TEXT', main.id, { name: 'Label', text: 'Go' })
  source.addPage('Screens')
  const graph = await savedAndOpened(source)
  const editor = createEditor({ graph })
  cleanups.push(() => editor.dispose())
  const button = named(graph, 'Button')
  editor.select([button.id])
  editor.deleteSelected()
  editor.undoAction()
  graph.runOutsideEdits(() =>
    graph.createInstance(button.id, graph.getPages()[1].id, { name: 'Use' })
  )
  const saved = async () => {
    const file = await savedAndOpened(graph)
    const kept = named(file, 'Button')
    return {
      labels: file.getChildren(named(file, 'Use').id).map((layer) => layer.text),
      page: file.getNode(kept.parentId ?? '')?.name,
      deletedFrom: kept.deletedFrom.length,
      place: { x: kept.x, y: kept.y }
    }
  }
  for (let round = 0; round < 2; round++) {
    editor.redoAction()
    expect(await saved()).toEqual({
      labels: ['Go'],
      page: 'Internal Only Canvas',
      deletedFrom: 1,
      place
    })
    editor.undoAction()
    expect(await saved()).toEqual({ labels: ['Go'], page: 'Page 1', deletedFrom: 0, place })
  }
})
