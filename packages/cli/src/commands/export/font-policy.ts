import { prepareGraphFonts, type DocumentFontStatus } from '@open-pencil/core/text'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { fail, printError } from '#cli/format'

export const FONT_POLICIES = new Set(['allow', 'strict', 'warn'])

/**
 * Reports the fonts a document could not load as `policy` asks: a warning, a failure before
 * anything is written (`strict`), or nothing (`allow`). A face whose texts all draw from the
 * glyphs saved in the file draws as saved, so it is no substitution.
 */
export function reportFontStatus(status: DocumentFontStatus, policy: string): void {
  if (policy === 'allow') {
    return
  }
  const substituted = status.issues.filter((face) => face.status !== 'saved-glyphs')
  if (substituted.length === 0) {
    return
  }
  const names = substituted.map((face) => `${face.family} ${face.name}`).join(', ')
  const message = `Font substitution: ${names}`
  if (policy === 'strict') {
    printError(message)
    process.exit(1)
  }
  console.error(fail(message))
}

export async function applyExportFontPolicy(
  graph: SceneGraph,
  roots: string[],
  format: string,
  policy: string
): Promise<void> {
  if (policy === 'allow' || !['PNG', 'JPG', 'WEBP', 'PDF', 'LOTTIE', 'DOTLOTTIE'].includes(format))
    return
  reportFontStatus(await prepareGraphFonts(graph, roots), policy)
}

export function exportFontRoots(
  nodeId: string | undefined,
  pageId: string,
  pageIds: string[],
  wholeDocument: boolean
): string[] {
  if (nodeId) return [nodeId]
  return wholeDocument ? pageIds : [pageId]
}
