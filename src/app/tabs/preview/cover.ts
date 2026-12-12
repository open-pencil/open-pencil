import { onScopeDispose, shallowRef, type ShallowRef } from 'vue'

import { documentThumbnailSubject } from '@open-pencil/core/io/formats/fig'
import { thumbnailFrame } from '@open-pencil/core/io/formats/raster'

import type { EditorStore } from '@/app/editor/session'
import {
  drawHomeCardCover,
  homeCardCoverFromTiles,
  loadRecentFileThumbnail
} from '@/app/recent-files'

/**
 * A tab's preview: its document's cover as a Home card shows it, drawn while the tab is in front,
 * since a hidden tab gives its renderer back. `version` is the canvas version it was drawn at;
 * null for a cover read from the file, which any drawing replaces.
 */
interface TabPreview {
  url: string | null
  version: number | null
}

type PreviewDocument = Pick<
  EditorStore,
  'graph' | 'renderer' | 'canvasRenderers' | 'state' | 'getDocumentFilePath' | 'runInScope'
>

const previews = new WeakMap<PreviewDocument, ShallowRef<TabPreview>>()

function pngURL(bytes: Uint8Array): string {
  return URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
}

/** The store's preview, kept in its scope, so closing the tab lets the picture go. */
function previewOf(store: PreviewDocument): ShallowRef<TabPreview> | null {
  const existing = previews.get(store)
  if (existing) return existing
  const created = store.runInScope(() => {
    const preview = shallowRef<TabPreview>({ url: null, version: null })
    onScopeDispose(() => {
      if (preview.value.url) URL.revokeObjectURL(preview.value.url)
      previews.delete(store)
    })
    return preview
  })
  if (created) previews.set(store, created)
  return created ?? null
}

/** Nothing drawn or read for it yet. */
function isBlank(preview: ShallowRef<TabPreview>): boolean {
  return preview.value.url === null && preview.value.version === null
}

function setPreview(preview: ShallowRef<TabPreview>, next: TabPreview): void {
  if (preview.value.url) URL.revokeObjectURL(preview.value.url)
  preview.value = next
}

/** Whether the document has anything for its cover to frame. */
function hasCover(store: PreviewDocument): boolean {
  const subject = documentThumbnailSubject(store.graph)
  return (
    !!subject && !!thumbnailFrame(store.graph, subject.pageId, 1, 1, 'contain', subject.nodeIds)
  )
}

/** The picture a tab's preview shows, or null before one is drawn or read. */
export function tabPreviewURL(store: PreviewDocument): string | null {
  return previewOf(store)?.value.url ?? null
}

/**
 * Draws the tab's preview again if its document changed since, while its canvas is there to draw
 * with. With `tilesOnly`, only from what the canvas already holds, which is quick enough to do as
 * the tab leaves the front.
 */
export function refreshTabPreview(
  store: PreviewDocument,
  { tilesOnly = false }: { tilesOnly?: boolean } = {}
): void {
  const renderer = store.renderer
  if (!renderer || renderer.isDestroyed()) return
  const preview = previewOf(store)
  const version = store.state.canvasVersion
  if (!preview || preview.value.version === version) return
  // A document with nothing left to show has no cover, which needs no drawing to know.
  if (!hasCover(store)) {
    setPreview(preview, { url: null, version })
    return
  }
  const cover = tilesOnly ? homeCardCoverFromTiles(store) : drawHomeCardCover(store, renderer)
  if (cover) setPreview(preview, { url: pngURL(cover), version })
  else if (!tilesOnly) setPreview(preview, { url: null, version })
}

/**
 * Reads the cover of a tab's file, as Home lists it, for a tab never drawn since it opened, such
 * as one restored from the last session and not shown yet.
 */
export async function loadTabPreview(store: PreviewDocument): Promise<void> {
  const path = store.getDocumentFilePath()
  const preview = previewOf(store)
  if (!path || !preview || !isBlank(preview)) return
  const bytes = await loadRecentFileThumbnail(path).catch(() => null)
  // Drawn meanwhile, the document's own cover wins over the file's; closed, it keeps nothing.
  const stillWanted = previews.get(store) === preview && isBlank(preview)
  if (bytes && stillWanted) {
    setPreview(preview, { url: pngURL(bytes), version: null })
  }
}
