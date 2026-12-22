import { afterEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  clearRecentFiles,
  forgetMissingRecentFiles,
  forgetRecentFile,
  recentDocumentIdOf,
  recentDocumentKind,
  recentDocuments,
  recentDocumentView,
  recentFiles,
  recentLocalFileAt,
  recentLocalFilePaths,
  rememberRecentDocumentView,
  rememberRecentFile,
  rememberRecentStorageDocument,
  type RecentDocument
} from '@/app/recent-files'
import { recentFilesLimit } from '@/app/recent-files/preferences'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
  Reflect.deleteProperty(globalThis, 'window')
  await clearRecentFiles()
})

describe('recent documents', () => {
  test('keeps the latest local file first without duplicates', () => {
    recentDocuments.value = []

    rememberRecentFile('/tmp/first.fig', 'design')
    rememberRecentFile('/tmp/second.fig', 'design')
    rememberRecentFile('/tmp/first.fig', 'design')

    expect(recentFiles.value.map(({ kind, name }) => ({ kind, name }))).toEqual([
      { kind: 'local', name: 'first.fig' },
      { kind: 'local', name: 'second.fig' }
    ])
    expect(recentLocalFileAt(0)).toBe('/tmp/first.fig')
  })

  test('lists a file once under its verbatim and plain Windows paths', () => {
    const updatedAt = '2026-11-29T00:00:00.000Z'
    const local = (path: string): RecentDocument => ({
      id: `local:${path}`,
      kind: 'local',
      path,
      name: 'g.fig',
      updatedAt
    })
    const tooLong = `\\\\?\\C:\\${'a'.repeat(260)}\\g.fig`
    recentDocuments.value = [
      local('\\\\?\\C:\\figs\\g.fig'),
      local('\\\\?\\C:\\figs\\f.fig'),
      local(tooLong)
    ]
    expect(recentLocalFileAt(0)).toBe('C:\\figs\\g.fig')

    rememberRecentFile('C:\\figs\\f.fig', 'design')

    expect(recentFiles.value.map(({ id }) => id)).toEqual([
      'local:C:\\figs\\f.fig',
      'local:C:\\figs\\g.fig',
      `local:${tooLong}`
    ])
  })

  test('keeps the verbatim path of a file its plain path would not name', () => {
    const paths = ['designs.\\g.fig', 'designs \\g.fig', 'con.fig', 'com0.fig'].map(
      (path) => `\\\\?\\C:\\${path}`
    )
    recentDocuments.value = paths.map((path) => ({
      id: `local:${path}`,
      kind: 'local',
      path,
      name: 'g.fig',
      updatedAt: '2026-11-29T00:00:00.000Z'
    }))

    expect(recentLocalFilePaths.value).toEqual([...paths.slice(0, 3), 'C:\\com0.fig'])
  })

  test('finds the view of a file recorded under its verbatim path', () => {
    const view = { pageId: '0:1', center: { x: 10, y: 20 }, zoom: 2 }
    const path = '\\\\?\\C:\\figs\\g.fig'
    recentDocuments.value = [
      { id: `local:${path}`, kind: 'local', path, name: 'g.fig', updatedAt: '2026-11-29', view }
    ]
    const id = expectDefined(recentDocumentIdOf(path, null), 'recent file id')
    expect(id).toBe(expectDefined(recentDocumentIdOf('C:\\figs\\g.fig', null), 'plain path id'))
    expect(recentDocumentView(id)).toEqual(view)

    rememberRecentDocumentView(id, { ...view, zoom: 3 })
    rememberRecentFile('C:\\figs\\g.fig', 'design')

    expect(recentDocumentView(id)).toEqual({ ...view, zoom: 3 })
  })

  test('keeps the view of a file a lowered limit hid when it is opened again', () => {
    const view = { pageId: '0:1', center: { x: 10, y: 20 }, zoom: 2 }
    const limit = recentFilesLimit.value
    try {
      rememberRecentFile('/tmp/hidden.fig', 'design')
      rememberRecentDocumentView('local:/tmp/hidden.fig', view)
      rememberRecentFile('/tmp/newer.fig', 'design')
      recentFilesLimit.value = 1
      expect(recentLocalFilePaths.value).not.toContain('/tmp/hidden.fig')

      rememberRecentFile('/tmp/hidden.fig', 'design')

      expect(recentDocumentView('local:/tmp/hidden.fig')).toEqual(view)
    } finally {
      recentFilesLimit.value = limit
    }
  })

  test('tracks storage documents alongside local files', () => {
    rememberRecentFile('/tmp/local.fig', 'design')
    rememberRecentStorageDocument(
      { providerId: 's3-compatible', documentId: 'remote-1' },
      'Remote design',
      'design'
    )

    expect(recentFiles.value.map(({ id, kind, name }) => ({ id, kind, name }))).toEqual([
      {
        id: 'storage:s3-compatible:remote-1',
        kind: 'storage',
        name: 'Remote design'
      },
      { id: 'local:/tmp/local.fig', kind: 'local', name: 'local.fig' }
    ])
    expect(recentLocalFileAt(0)).toBe('/tmp/local.fig')
  })

  test('keeps documents of different server profiles apart', () => {
    const document = {
      providerId: 'openpencil-cloud',
      containerId: 'workspace-1',
      documentId: 'doc-1'
    }
    rememberRecentStorageDocument({ ...document, profileId: 'server-a' }, 'On A', 'design')
    rememberRecentStorageDocument({ ...document, profileId: 'server-b' }, 'On B', 'design')

    expect(recentFiles.value.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: 'storage:openpencil-cloud:server-b:doc-1', name: 'On B' },
      { id: 'storage:openpencil-cloud:server-a:doc-1', name: 'On A' }
    ])
    expect(recentFiles.value[0]).toMatchObject({
      profileId: 'server-b',
      containerId: 'workspace-1'
    })
  })

  test('forgets missing local files and clears the list', () => {
    rememberRecentFile('/tmp/first.fig', 'design')
    rememberRecentFile('/tmp/second.fig', 'design')

    forgetRecentFile('/tmp/first.fig')
    expect(recentFiles.value.map((document) => document.name)).toEqual(['second.fig'])

    clearRecentFiles()
    expect(recentFiles.value).toEqual([])
    expect(recentLocalFileAt(0)).toBeNull()
  })

  test('remembers whether each file is a design or a board, whatever its name', () => {
    rememberRecentFile('/tmp/plan.fig', 'board')
    rememberRecentFile('/tmp/screens.fig', 'design')
    rememberRecentStorageDocument(
      { providerId: 's3-compatible', documentId: 'b' },
      'Retro',
      'board'
    )
    expect(recentFiles.value.map(({ name, documentKind }) => [name, documentKind])).toEqual([
      ['Retro', 'board'],
      ['screens.fig', 'design'],
      ['plan.fig', 'board']
    ])
    expect(recentFiles.value.map(recentDocumentKind)).toEqual(['board', 'design', 'board'])
  })

  test('reads the kind of files recorded before kinds were', () => {
    const updatedAt = new Date().toISOString()
    const legacy: RecentDocument[] = [
      { id: 'local:/tmp/plan.jam', kind: 'local', path: '/tmp/plan.jam', name: 'plan', updatedAt },
      { id: 'local:/tmp/ui.fig', kind: 'local', path: '/tmp/ui.fig', name: 'ui', updatedAt },
      {
        id: 'storage:s3-compatible:r',
        kind: 'storage',
        providerId: 's3-compatible',
        documentId: 'r',
        name: 'Remote',
        updatedAt
      }
    ]
    expect(legacy.map(recentDocumentKind)).toEqual(['board', 'design', 'design'])
  })

  test('forgets files the system reports missing', async () => {
    rememberRecentFile('/tmp/deleted.fig', 'design')
    rememberRecentFile('/tmp/kept.fig', 'design')
    rememberRecentStorageDocument(
      { providerId: 's3-compatible', documentId: 'remote-1' },
      'Remote design',
      'design'
    )
    await mockTauriIPC((cmd, args) => {
      expect(cmd).toBe('missing_recent_files')
      expect(args).toEqual({ paths: ['/tmp/kept.fig', '/tmp/deleted.fig'] })
      return ['/tmp/deleted.fig']
    })

    await forgetMissingRecentFiles()

    expect(recentFiles.value.map((document) => document.name)).toEqual([
      'Remote design',
      'kept.fig'
    ])
  })

  test('forgets a missing file recorded under its verbatim path while a view is kept', async () => {
    const path = '\\\\?\\C:\\figs\\gone.fig'
    recentDocuments.value = [
      { id: `local:${path}`, kind: 'local', path, name: 'gone.fig', updatedAt: '2026-11-29' }
    ]
    await mockTauriIPC(() => {
      rememberRecentDocumentView(expectDefined(recentDocumentIdOf(path, null), 'recent file id'), {
        pageId: '0:1',
        center: { x: 0, y: 0 },
        zoom: 1
      })
      return ['C:\\figs\\gone.fig']
    })

    await forgetMissingRecentFiles()

    expect(recentFiles.value).toEqual([])
  })

  test('keeps a file opened again while it was checked', async () => {
    rememberRecentFile('/tmp/restored.fig', 'design')
    const checked = recentDocuments.value[0]
    await mockTauriIPC(() => {
      // Saved again under the same path while the check ran.
      recentDocuments.value = [{ ...checked, updatedAt: '2099-01-01T00:00:00.000Z' }]
      return ['/tmp/restored.fig']
    })

    await forgetMissingRecentFiles()

    expect(recentFiles.value.map((document) => document.name)).toEqual(['restored.fig'])
  })

  test('keeps every file when the check fails', async () => {
    rememberRecentFile('/tmp/kept.fig', 'design')
    await mockTauriIPC(() => {
      throw new Error('check failed')
    })

    await forgetMissingRecentFiles()

    expect(recentFiles.value.map((document) => document.name)).toEqual(['kept.fig'])
  })
})
