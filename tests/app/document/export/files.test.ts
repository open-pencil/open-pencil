import { afterEach, describe, expect, test, vi } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { IORegistry, svgFormat } from '@open-pencil/core/io'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createDocumentExportActions } from '@/app/document/export/create'
import { saveExportedFile } from '@/app/document/export/files'
import * as capability from '@/app/document/io/capability'
import { watchTauriFile } from '@/app/document/io/watch/targets'
import { chooseTauriOpenPaths, readTauriDesignFile } from '@/app/shell/menu/files'
import { toast, toastDuration } from '@/app/shell/ui'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  vi.restoreAllMocks()
  toast.toasts.value = []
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

  test('reports an aborted commit after the picker returned a destination', async () => {
    vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(true)
    const aborted = new DOMException('The browser could not finish writing', 'AbortError')
    const writable = asDouble<FileSystemWritableFileStream>({
      write: vi.fn(async () => undefined),
      close: vi.fn(async () => {
        throw aborted
      })
    })
    const handle = asDouble<FileSystemFileHandle>({ createWritable: async () => writable })
    vi.spyOn(capability, 'pickBrowserSaveFile').mockResolvedValue(handle)
    const download = vi.fn()

    await expect(save(download)).rejects.toBe(aborted)
    expect(download).not.toHaveBeenCalled()
  })

  test('keeps an export write failure visible until dismissed', async () => {
    vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(true)
    const writable = asDouble<FileSystemWritableFileStream>({
      write: vi.fn(async () => undefined),
      close: vi.fn(async () => {
        throw new DOMException('The save did not finish', 'AbortError')
      })
    })
    const handle = asDouble<FileSystemFileHandle>({ createWritable: async () => writable })
    vi.spyOn(capability, 'pickBrowserSaveFile').mockResolvedValue(handle)

    const editor = createEditor()
    const nodeId = editor.createShape('RECTANGLE', 0, 0, 30, 20)
    const download = vi.fn()
    const actions = createDocumentExportActions(
      editor,
      editor.state,
      new IORegistry([svgFormat]),
      download
    )

    try {
      await actions.exportTarget({ scope: 'node', nodeId }, 'svg')
      const notice = expectDefined(
        toast.toasts.value.find((entry) => entry.message.includes('The save did not finish'))
      )
      expect(toastDuration(notice)).toBe(0)
      expect(download).not.toHaveBeenCalled()
      toast.remove(notice.id)
      expect(toast.toasts.value).not.toContain(notice)
    } finally {
      editor.dispose()
    }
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

describe('Tauri file actions', () => {
  test('chooses multiple design files through plugin-dialog', async () => {
    await mockTauriIPC((cmd, args) => {
      expect(cmd).toBe('plugin:dialog|open')
      expect(args).toEqual({
        options: {
          filters: [
            {
              name: 'Design file',
              extensions: expect.arrayContaining(['fig', 'pen', 'sketch', 'html'])
            }
          ],
          multiple: true
        }
      })
      return ['/tmp/design.fig', '/tmp/design.pen']
    })

    await expect(chooseTauriOpenPaths()).resolves.toEqual(['/tmp/design.fig', '/tmp/design.pen'])
  })

  test('rejects unsupported Tauri design files before reading them', async () => {
    await expect(readTauriDesignFile('/tmp/design.xd')).rejects.toThrow(
      'Unsupported document format: /tmp/design.xd'
    )
  })

  test('reads a Tauri design file into a File object', async () => {
    await mockTauriIPC((cmd, args) => {
      expect(cmd).toBe('plugin:fs|read_file')
      expect(args).toEqual({ path: '/tmp/design.pen', options: undefined })
      return [123, 34, 97, 34, 58, 49, 125]
    })

    const file = await readTauriDesignFile('/tmp/design.pen')

    expect(file.name).toBe('design.pen')
    await expect(file.text()).resolves.toBe('{"a":1}')
  })

  test('names a file read from a Windows path by its last segment', async () => {
    await mockTauriIPC(() => [123, 125])

    const file = await readTauriDesignFile('C:\\Users\\me\\Design File.pen')

    expect(file.name).toBe('Design File.pen')
  })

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

  test('watches Tauri files and ignores recent local writes', async () => {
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
      () => calls.push('reload')
    )
    watcher.onEvent?.({ type: { modify: { kind: 'data' } } })
    expect(calls).toEqual(['reload'])
    // macOS updates a file's last-used date when it is opened, which changes nothing on screen.
    watcher.onEvent?.({ type: { modify: { kind: 'metadata', mode: 'extended' } } })
    expect(calls).toEqual(['reload'])

    await clearTauriMocks()
    await mockTauriIPC((cmd, args) => {
      if (cmd === 'plugin:fs|watch') {
        watcher.onEvent = (
          args as { onEvent: { onmessage: (event: unknown) => void } }
        ).onEvent.onmessage
        return 8
      }
      calls.push(cmd)
      return null
    })
    calls.length = 0
    await watchTauriFile(
      '/tmp/design.fig',
      () => Date.now(),
      () => calls.push('reload')
    )
    watcher.onEvent?.({ type: { modify: { kind: 'data' } } })
    expect(calls).toEqual([])

    unwatch()
  })
})
