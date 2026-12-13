import { afterEach, expect, test, vi } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { IORegistry, svgFormat } from '@open-pencil/core/io'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createDocumentExportActions } from '@/app/document/export/create'
import * as capability from '@/app/document/io/capability'
import { toast, toastDuration } from '@/app/shell/ui'

afterEach(() => {
  vi.restoreAllMocks()
  toast.toasts.value = []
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

test('tells the user what a saved export left out, by the layers it came from', async () => {
  vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(false)
  const editor = createEditor()
  const nodeId = editor.createShape('RECTANGLE', 0, 0, 30, 20)
  const exportSVG = expectDefined(svgFormat.exportContent)
  const leaving = {
    ...svgFormat,
    exportContent: async (...args: Parameters<typeof exportSVG>) => ({
      ...(await exportSVG(...args)),
      warnings: [
        {
          code: 'unsupported-feature' as const,
          feature: 'blend mode',
          nodeId,
          nodeName: 'Card',
          message: 'The MULTIPLY blend mode is drawn as normal.'
        }
      ]
    })
  }
  const download = vi.fn()
  const actions = createDocumentExportActions(
    editor,
    editor.state,
    new IORegistry([leaving]),
    download
  )

  try {
    await actions.exportTarget({ scope: 'node', nodeId }, 'svg')
    expect(download).toHaveBeenCalled()
    const notice = expectDefined(toast.toasts.value.find((entry) => entry.variant === 'warning'))
    expect(notice.message).toContain('Card')
  } finally {
    editor.dispose()
  }
})

test('puts what a batch of exports left out in one notice', async () => {
  vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(false)
  const editor = createEditor()
  const ids = [
    editor.createShape('RECTANGLE', 0, 0, 30, 20),
    editor.createShape('ELLIPSE', 40, 0, 30, 20)
  ]
  const exportSVG = expectDefined(svgFormat.exportContent)
  const leaving = {
    ...svgFormat,
    exportContent: async (...args: Parameters<typeof exportSVG>) => {
      const [request] = args
      const nodeId = request.target.scope === 'node' ? request.target.nodeId : ''
      return {
        ...(await exportSVG(...args)),
        warnings: [
          {
            code: 'unsupported-feature' as const,
            feature: 'blend mode',
            nodeId,
            nodeName: nodeId === ids[0] ? 'First' : 'Second',
            message: 'The MULTIPLY blend mode is drawn as normal.'
          }
        ]
      }
    }
  }
  const actions = createDocumentExportActions(
    editor,
    editor.state,
    new IORegistry([leaving]),
    vi.fn()
  )

  try {
    await actions.exportTargets(
      ids.map((nodeId) => ({ target: { scope: 'node' as const, nodeId }, formatId: 'svg' }))
    )
    const notices = toast.toasts.value.filter((entry) => entry.variant === 'warning')
    expect(notices).toHaveLength(1)
    expect(notices[0].message).toContain('First')
    expect(notices[0].message).toContain('Second')
  } finally {
    editor.dispose()
  }
})

test('names a file in a batch by its entry in the zip', async () => {
  vi.spyOn(capability, 'supportsFileSystemAccess').mockReturnValue(false)
  const editor = createEditor()
  const ids = [
    editor.createShape('RECTANGLE', 0, 0, 30, 20),
    editor.createShape('RECTANGLE', 40, 0, 30, 20)
  ]
  for (const id of ids) editor.graph.updateNode(id, { name: 'Card' })
  const exportSVG = expectDefined(svgFormat.exportContent)
  const leaving = {
    ...svgFormat,
    exportContent: async (...args: Parameters<typeof exportSVG>) => {
      const [request] = args
      const second = request.target.scope === 'node' && request.target.nodeId === ids[1]
      return {
        ...(await exportSVG(...args)),
        ...(second && {
          warnings: [
            {
              code: 'unsupported-feature' as const,
              feature: 'blend mode',
              nodeId: ids[1],
              nodeName: 'Card',
              message: 'The MULTIPLY blend mode is drawn as normal.'
            }
          ]
        })
      }
    }
  }
  const actions = createDocumentExportActions(
    editor,
    editor.state,
    new IORegistry([leaving]),
    vi.fn()
  )

  try {
    await actions.exportTargets(
      ids.map((nodeId) => ({ target: { scope: 'node' as const, nodeId }, formatId: 'svg' }))
    )
    const notice = expectDefined(toast.toasts.value.find((entry) => entry.variant === 'warning'))
    expect(notice.message).toContain('Card (2).svg')
  } finally {
    editor.dispose()
  }
})
