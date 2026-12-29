import { expect, test } from 'bun:test'

import { extendedCollectionFile } from '@open-pencil/test-support/fig/extended-collection'

import { parseFigFile, parseFigFileViaWorker } from '#core/io/formats/fig/read'
import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'
import { readerDiagnostics } from '#core/kiwi/fig/session/document-state'
import type { FigReaderDiagnostic } from '#core/kiwi/fig/session/options'

const OVERRIDE: FigReaderDiagnostic = {
  kind: 'variable-override',
  diagnostic: {
    sourceId: '1:6',
    collectionId: '1:5',
    variableId: '1:4',
    reason: 'unsupported-variable-override'
  }
}

test('a value an extended collection changes is reported, and its variable keeps the library’s', async () => {
  const graph = await parseFigFile(await extendedCollectionFile())
  expect(readerDiagnostics(graph)).toEqual([OVERRIDE])
  expect(graph.resolveVariable('1:4')).toBe(8)
})

test('what the reader worker skipped while opening reaches the document', async () => {
  const bytes = await extendedCollectionFile()
  const graph = await parseFigFileViaWorker(bytes.buffer, { populate: 'none' })
  try {
    expect(readerDiagnostics(graph)).toEqual([OVERRIDE])
  } finally {
    releaseFigPopulationWorker(graph)
  }
})
