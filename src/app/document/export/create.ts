import type { Editor, EditorState } from '@open-pencil/core'
import type { BuiltinIOFormatId, ExportRequest, IORegistry } from '@open-pencil/core/io'
import { errorMessage } from '@open-pencil/std/errors'

import {
  createExportTargetActions,
  getExportBaseName,
  getExportBytes,
  getExportFileName,
  getExportOptions,
  saveExportedFile,
  type ExportedFile
} from '@/app/document/export/files'
import type { ExportOptions } from '@/app/document/export/types'
import { bundleExportFiles } from '@/app/document/export/zip'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { trackDocumentFormat } from '@/app/telemetry'

type DownloadBlob = (data: Uint8Array, filename: string, mime: string) => void

export interface ExportTargetRequest {
  target: ExportRequest['target']
  formatId: string
  options?: ExportOptions
}

export function createDocumentExportActions(
  editor: Editor,
  state: EditorState,
  io: IORegistry,
  downloadBlob: DownloadBlob
) {
  const { renderExportImage, getSelectionExportTarget, listSelectionExportFormats } =
    createExportTargetActions(editor, state, io)

  async function renderExportFile(
    graph: ExportRequest['graph'],
    target: ExportRequest['target'],
    formatId: string,
    options?: ExportOptions
  ): Promise<ExportedFile> {
    const format = io.getFormat(formatId)
    if (!format) throw new Error(`Unknown export format: ${formatId}`)

    const exportOptions = getExportOptions(format, options)

    const renderer = editor.graph === graph ? editor.renderer : undefined
    const result = await io.exportContent(
      formatId,
      { graph, target },
      exportOptions,
      renderer ? { canvasKit: renderer.ck, renderer } : undefined
    )

    const baseName = getExportBaseName(graph, target)
    return {
      bytes: getExportBytes(result.data),
      fileName: getExportFileName(baseName, format, result.extension, options),
      format: format.label,
      ext: `.${result.extension}`,
      mime: result.mimeType
    }
  }

  async function saveExportFile(file: ExportedFile): Promise<boolean> {
    try {
      return await saveExportedFile(
        file.bytes,
        file.fileName,
        file.format,
        file.ext,
        file.mime,
        downloadBlob
      )
    } catch (error) {
      toast.error(
        notificationMessages.get().operationFailed({ error: errorMessage(error) }),
        undefined,
        {
          sticky: true
        }
      )
      return false
    }
  }

  async function exportTarget(
    target: ExportRequest['target'],
    formatId: string,
    options?: ExportOptions
  ) {
    if (await saveExportFile(await renderExportFile(editor.graph, target, formatId, options))) {
      trackDocumentFormat('document_exported', formatId)
    }
  }

  // Export a batch of targets. A single file downloads directly; multiple files
  // are bundled into one zip so the user gets a single download.
  async function exportTargets(requests: ExportTargetRequest[]) {
    if (requests.length === 0) return

    // A reload may replace the editor's graph between two renders.
    const graph = editor.graph
    const files: ExportedFile[] = []
    for (const request of requests) {
      files.push(await renderExportFile(graph, request.target, request.formatId, request.options))
    }

    const baseNames = new Set(requests.map((r) => getExportBaseName(graph, r.target)))
    const zipBaseName = baseNames.size === 1 ? [...baseNames][0] : 'export'
    const saved =
      files.length === 1
        ? await saveExportFile(files[0])
        : await saveExportFile({
            bytes: bundleExportFiles(files),
            fileName: `${zipBaseName}.zip`,
            format: 'ZIP',
            ext: '.zip',
            mime: 'application/zip'
          })
    // Counted once delivered, so a failed render or a cancelled save is not an export.
    if (saved)
      for (const { formatId } of requests) trackDocumentFormat('document_exported', formatId)
  }

  async function exportSelection(scale: number, formatId: BuiltinIOFormatId) {
    await exportTarget(getSelectionExportTarget(), formatId, { scale })
  }

  return {
    renderExportImage,
    listSelectionExportFormats,
    exportTarget,
    exportTargets,
    exportSelection
  }
}
