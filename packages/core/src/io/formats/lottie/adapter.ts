import type { SceneNode } from '@open-pencil/scene-graph'

import { singleExportNode } from '#core/io/targets'
import type { ExportRequest, ExportWarning, IOContext, IOFormatAdapter } from '#core/io/types'

import type { LottieExportOptions } from './export'
import { DOTLOTTIE_MIME_TYPE } from './media'

/** A layer's Lottie animation and what it left out, the colors in sRGB, which Lottie holds. */
async function exportLottieAnimation(
  source: ExportRequest,
  options: LottieExportOptions | undefined,
  context: IOContext | undefined
) {
  const { graphInSRGB } = await import('#core/io/srgb')
  const { graph, copied } = await graphInSRGB(source.graph)
  const request = { ...source, graph }
  const nodeId = singleExportNode(request.target)
  if (!nodeId) throw new Error('Lottie exports one layer at a time')
  if (request.graph.getNode(nodeId)?.type === 'CANVAS')
    throw new Error('Lottie exports a layer, not a page')
  const { exportLottieDocument } = await import('./document')
  // A copy is drawn by the headless renderer, not the host's, which drew the original.
  const result = await exportLottieDocument(request.graph, nodeId, {
    ...options,
    renderer: copied ? null : context?.renderer
  })
  if (!result) throw new Error('Nothing to export')
  return {
    animation: result.animation,
    ...(result.warnings.length > 0 && { warnings: result.warnings })
  }
}

/** How each file a Lottie export writes is typed and named. */
const LOTTIE_JSON = { mimeType: 'application/json', extension: 'json' } as const
const DOTLOTTIE_FILE = { mimeType: DOTLOTTIE_MIME_TYPE, extension: 'lottie' } as const

/** Whether an export may be the file the animation came from: not when it asks for a frame rate. */
const reusesOriginal = (options: LottieExportOptions | undefined) =>
  options?.frameRate === undefined

/** Lottie and dotLottie: any layer, one at a time, as an animation is one layer's timeline. */
const LOTTIE_EXPORT = {
  role: 'derived-export',
  category: 'vector',
  support: { exportSelection: true, exportNode: true },
  exportsNode: (node: SceneNode) => node.type !== 'CANVAS',
  // An animation has a size of its own, so no export scale or quality.
  exportOptions: { scale: false, quality: false }
} as const

export const lottieFormat: IOFormatAdapter<'lottie'> = {
  ...LOTTIE_EXPORT,
  id: 'lottie',
  label: 'Lottie',
  extensions: ['json'],
  mimeTypes: ['application/json'],
  async exportContent(source, options?: LottieExportOptions, context?: IOContext) {
    const { originalLottieJSON } = await import('./original')
    // An animation as it was imported exports as the file it came from.
    const original = reusesOriginal(options)
      ? originalLottieJSON(source.graph, singleExportNode(source.target) ?? '')
      : null
    if (original !== null)
      return { format: 'lottie', ...LOTTIE_JSON, data: original, encoding: 'utf8' }
    const { animation, ...rest } = await exportLottieAnimation(source, options, context)
    return {
      format: 'lottie',
      ...LOTTIE_JSON,
      data: JSON.stringify(animation),
      encoding: 'utf8',
      ...rest
    }
  }
}

/**
 * A layer's animation as a `.lottie` archive: the file it was imported from while unedited, else
 * one built from its layers, with what that left out.
 */
export async function dotLottieFile(
  source: ExportRequest,
  options?: LottieExportOptions,
  context?: IOContext
): Promise<{ data: Uint8Array; warnings?: ExportWarning[] }> {
  const { dotLottieArchive } = await import('./dotlottie')
  const { originalDotLottie } = await import('./original')
  const original = reusesOriginal(options)
    ? originalDotLottie(source.graph, singleExportNode(source.target) ?? '')
    : null
  if (original) return { data: original }
  const { animation, ...rest } = await exportLottieAnimation(source, options, context)
  return { data: dotLottieArchive(animation), ...rest }
}

export const dotLottieFormat: IOFormatAdapter<'dotlottie'> = {
  ...LOTTIE_EXPORT,
  id: 'dotlottie',
  label: 'dotLottie',
  extensions: ['lottie'],
  mimeTypes: [DOTLOTTIE_MIME_TYPE],
  async exportContent(source, options?: LottieExportOptions, context?: IOContext) {
    const file = await dotLottieFile(source, options, context)
    return { format: 'dotlottie', ...DOTLOTTIE_FILE, ...file }
  }
}
