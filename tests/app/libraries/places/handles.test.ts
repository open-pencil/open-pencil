import { expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { keepLibraryFile, keptLibraryFile } from '@/app/libraries/places/handles'

function given(name: string): FileSystemFileHandle {
  return { kind: 'file', name } as FileSystemFileHandle
}

const summary = {
  libraryId: 'handles-kit',
  name: 'Kit',
  latestRevisionId: 'r1',
  publishedAt: '',
  assetCount: 1
}

test('a library file and its copy given to a browser are kept apart', async () => {
  await keepLibraryFile({ handle: given('kit.fig'), summary })
  await keepLibraryFile({ handle: given('kit copy.fig'), summary })

  expect((await keptLibraryFile('handles-kit', 'kit.fig'))?.handle.name).toBe('kit.fig')
  expect((await keptLibraryFile('handles-kit', 'kit copy.fig'))?.handle.name).toBe('kit copy.fig')
  expect(await keptLibraryFile('handles-kit', 'other.fig')).toBeNull()
})
