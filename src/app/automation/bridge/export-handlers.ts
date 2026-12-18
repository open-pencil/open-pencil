import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import type { ExportImageOptions } from '@open-pencil/core/figma-api'
import type { RasterExportFormat } from '@open-pencil/core/io/formats/raster'
import { selectionToJSX } from '@open-pencil/design-jsx'
import { sceneNodesToTailwindJSX } from '@open-pencil/dom-css/export'

import type { AutomationTarget } from '@/app/automation/bridge/target'
import type { EditorStore } from '@/app/editor/active-store'

/** A raster export of the target document, whether or not its canvas is on screen. */
export function renderAutomationImage(
  store: EditorStore,
  nodeIds: string[],
  { scale = 1, format = 'PNG', pageId, useAbsoluteBounds, colorSpace, quality }: ExportImageOptions
): Promise<Uint8Array | null> {
  return store.renderExportImage(nodeIds, scale, format, pageId, {
    useAbsoluteBounds,
    colorSpace,
    quality
  })
}

const MIME_TYPES: Record<RasterExportFormat, string> = {
  PNG: 'image/png',
  JPG: 'image/jpeg',
  WEBP: 'image/webp'
}

const RASTER_FORMATS: RasterExportFormat[] = ['PNG', 'JPG', 'WEBP']

/** A raster export: the layers, else every layer of the target page, as a file export does. */
const exportArgsSchema = v.object({
  nodeIds: v.optional(v.array(v.string())),
  scale: v.optional(v.number()),
  // `jpg` and `JPG` name one format, whichever case a caller spells it in.
  format: v.optional(v.pipe(v.string(), v.toUpperCase(), v.picklist(RASTER_FORMATS)), 'PNG'),
  quality: v.optional(v.number())
})

export async function handleExport(target: AutomationTarget, args: unknown): Promise<unknown> {
  const parsed = v.safeParse(exportArgsSchema, args ?? {})
  if (!parsed.success) throw new Error(`Invalid export arguments: ${v.summarize(parsed.issues)}`)
  const { nodeIds, scale, format, quality } = parsed.output
  const ids = nodeIds ?? target.store.graph.getChildren(target.pageId).map((node) => node.id)
  if (ids.length === 0) throw new Error('No nodes to export')
  const data = await renderAutomationImage(target.store, ids, {
    scale,
    format,
    quality,
    pageId: target.pageId
  })
  if (!data) throw new Error('The renderer returned no image for these layers')
  return { ok: true, result: { base64: fromUint8Array(data), mimeType: MIME_TYPES[format] } }
}

export async function handleExportJSX(target: AutomationTarget, args: unknown): Promise<unknown> {
  const store = target.store
  const jsxArgs = args as { nodeIds?: string[]; style?: string } | undefined
  const currentPage = store.graph.getNode(target.pageId)
  const nodeIds = jsxArgs?.nodeIds ?? currentPage?.childIds ?? []
  const jsx =
    jsxArgs?.style === 'tailwind'
      ? sceneNodesToTailwindJSX(store.graph, nodeIds)
      : selectionToJSX(nodeIds, store.graph)
  return { ok: true, result: { jsx } }
}
