import { afterEach, describe, expect, jest, test, vi } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { saveExportedFile } from '@/app/document/export/files'
import * as capability from '@/app/document/io/capability'
import { watchTauriFile } from '@/app/document/io/watch/targets'

import { settle } from '#tests/helpers/async'
import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  vi.restoreAllMocks()
  await clearTauriMocks()
  Reflect.deleteProperty(globalThis, 'window')
})

describe('browser export delivery', () => {
  const bytes = new Uint8Array([1, 2, 3])
  const save = (download: Parameters<typeof saveExportedFile>[5]) =>
    saveExportedFile(bytes, 'Export.png', 'PNG', '.png', 'image/png', download)

  test('dismissing the picker cancels without downloading', async () => {
    vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(true)
    vi.spyOn(capability, 'pickBrowserSaveFile').mockRejectedValue(
      new DOMException('Picker dismissed', 'AbortError')
    )
    const download = vi.fn()

    await expect(save(download)).resolves.toBe(false)
    expect(download).not.toHaveBeenCalled()
  })

  test.each([
    ['an aborted commit', 'write', 'close', new DOMException('Commit aborted', 'AbortError')],
    ['a failed write', 'close', 'write', new DOMException('Disk full', 'QuotaExceededError')]
  ] as const)('reports %s to a picked file instead of downloading', async (_, ok, fails, error) => {
    vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(true)
    const writable = asDouble<FileSystemWritableFileStream>({
      [ok]: vi.fn(async () => undefined),
      [fails]: vi.fn(async () => {
        throw error
      })
    })
    const handle = asDouble<FileSystemFileHandle>({ createWritable: async () => writable })
    vi.spyOn(capability, 'pickBrowserSaveFile').mockResolvedValue(handle)
    const download = vi.fn()

    await expect(save(download)).rejects.toBe(error)
    expect(download).not.toHaveBeenCalled()
  })

  test('downloads when a browser cannot write a picked file', async () => {
    vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(true)
    const handle = asDouble<FileSystemFileHandle>({
      createWritable: async () => {
        throw new DOMException('File writes unavailable here', 'NotAllowedError')
      }
    })
    vi.spyOn(capability, 'pickBrowserSaveFile').mockResolvedValue(handle)
    const download = vi.fn()

    await expect(save(download)).resolves.toBe(true)
    expect(download).toHaveBeenCalledWith(bytes, 'Export.png', 'image/png')
  })
})

describe('Tauri export and watch actions', () => {
  test('saves exports through Tauri dialog and fs APIs', async () => {
    const calls: Array<{ cmd: string; args: unknown; options: unknown }> = []
    await mockTauriIPC((cmd, args, options) => {
      calls.push({ cmd, args, options })
      if (cmd === 'plugin:dialog|save') return '/tmp/export.png'
      return null
    })

    await saveExportedFile(
      new Uint8Array([1, 2, 3]),
      'Export@1x.png',
      'PNG',
      '.png',
      'image/png',
      () => {
        throw new Error('browser download should not run in Tauri')
      }
    )

    expect(calls[0]).toEqual({
      cmd: 'plugin:dialog|save',
      args: {
        options: {
          defaultPath: 'Export@1x.png',
          filters: [{ name: 'PNG', extensions: ['png'] }]
        }
      },
      options: undefined
    })
    expect(calls[1]?.cmd).toBe('plugin:fs|write_file')
    expect([...new Uint8Array(calls[1]?.args as ArrayBuffer)]).toEqual([1, 2, 3])
    expect(calls[1]?.options).toEqual({
      headers: { path: '%2Ftmp%2Fexport.png', options: undefined }
    })
  })

  test('watches Tauri files for changes to their contents', async () => {
    const watcher: { onEvent: ((event: unknown) => void) | null } = { onEvent: null }
    const calls: string[] = []
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'plugin:fs|watch') {
        expect(args).toMatchObject({
          paths: ['/tmp/design.fig'],
          options: { delayMs: 500 }
        })
        watcher.onEvent = (
          args as { onEvent: { onmessage: (event: unknown) => void } }
        ).onEvent.onmessage
        return 7
      }
      calls.push(cmd)
      return null
    })

    const unwatch = await watchTauriFile(
      '/tmp/design.fig',
      () => 0,
      () => null,
      () => calls.push('reload')
    )
    watcher.onEvent?.({ type: { modify: { kind: 'data' } } })
    await settle()
    expect(calls).toEqual(['plugin:fs|stat', 'reload'])
    // macOS updates a file's last-used date when it is opened, which changes nothing on screen.
    watcher.onEvent?.({ type: { modify: { kind: 'metadata', mode: 'extended' } } })
    await settle()
    expect(calls).toEqual(['plugin:fs|stat', 'reload'])
    unwatch()
  })

  test.each([
    ['ignores the app’s own save once it settles', 20, 0],
    ['notices another program’s change made just after a save', 30, 1]
  ])('%s', async (_name, modified, reloads) => {
    const watcher: { onEvent: ((event: unknown) => void) | null } = { onEvent: null }
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'plugin:fs|watch') {
        watcher.onEvent = (
          args as { onEvent: { onmessage: (event: unknown) => void } }
        ).onEvent.onmessage
        return 7
      }
      return cmd === 'plugin:fs|stat' ? { mtime: modified } : null
    })
    jest.useFakeTimers()
    let reloaded = 0
    try {
      const savedAt = Date.now()
      const unwatch = await watchTauriFile(
        '/tmp/design.fig',
        () => savedAt,
        () => 20,
        () => reloaded++
      )
      watcher.onEvent?.({ type: { modify: { kind: 'data' } } })
      expect(reloaded).toBe(0)
      jest.advanceTimersByTime(1_000)
      jest.useRealTimers()
      await settle()
      expect(reloaded).toBe(reloads)
      unwatch()
    } finally {
      jest.useRealTimers()
    }
  })
})
