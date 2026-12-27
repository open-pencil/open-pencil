import { releaseFinishedRunCopies } from '@/app/ai/reply/run'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * Gives back what each open document can rebuild when memory is short: thumbnails drawn for layers
 * nothing shows, and the page copies a finished AI reply kept for `diff_changes`. Hidden canvases
 * already gave back their renderers; the documents themselves stay, as their tabs are open.
 */
export function releaseRebuildableMemory(stores: readonly EditorStore[]): void {
  for (const store of stores) {
    store.layerThumbnails.releaseIdle()
    releaseFinishedRunCopies(store)
  }
}
