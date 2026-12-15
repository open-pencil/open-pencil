import { expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { asDouble } from '@open-pencil/test-support/doubles'

import { LibraryFileHandles } from '@/app/libraries/places/handles'

function given(name: string) {
  return asDouble<FileSystemFileHandle>({ kind: 'file', name })
}

const summary = {
  libraryId: 'kit',
  name: 'Kit',
  latestRevisionId: 'r1',
  publishedAt: '',
  assetCount: 1
}

test('a library file and its copy given to a browser are kept apart', async () => {
  // A database of its own, so nothing it keeps reaches another case.
  const handles = new LibraryFileHandles(`library-files-${crypto.randomUUID()}`)
  await handles.keep({ handle: given('kit.fig'), summary })
  await handles.keep({ handle: given('kit copy.fig'), summary })

  expect((await handles.kept('kit', 'kit.fig'))?.handle.name).toBe('kit.fig')
  expect((await handles.kept('kit', 'kit copy.fig'))?.handle.name).toBe('kit copy.fig')
  expect(await handles.kept('kit', 'other.fig')).toBeNull()
  await handles.close()
})
