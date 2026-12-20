import { onScopeDispose, shallowRef, type ShallowRef } from 'vue'

import { resolveEditorProfile } from '@open-pencil/core'
import { documentThumbnailSubject } from '@open-pencil/core/io/formats/fig'
import { thumbnailFrame, tilesCanHoldPage } from '@open-pencil/core/io/formats/raster'
import { documentThumbnailId } from '@open-pencil/scene-graph/thumbnail'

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
  /** Counts the documents the tab has shown, so a cover read for an earlier one is dropped. */
  document: number
}

type PreviewDocument = Pick<
  EditorStore,
  | 'graph'
  | 'renderer'
  | 'canvasRenderers'
  | 'state'
  | 'getDocumentFilePath'
  | 'runInScope'
  | 'isPagePending'
  | 'onEditorEvent'
>

const previews = new WeakMap<PreviewDocument, ShallowRef<TabPreview>>()

function pngURL(bytes: Uint8Array): string {
  return URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
}

/**
 * The store's preview, kept in its scope, so closing the tab lets the picture go. Another document
 * opened into the tab starts it over.
 */
function previewOf(store: PreviewDocument): ShallowRef<TabPreview> | null {
  const existing = previews.get(store)
  if (existing) return existing
  const created = store.runInScope(() => {
    const preview = shallowRef<TabPreview>({ url: null, version: null, document: 0 })
    const stopReplaced = store.onEditorEvent('graph:replaced', () => {
      setPreview(preview, { url: null, version: null, document: preview.value.document + 1 })
    })
    onScopeDispose(() => {
      stopReplaced()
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

/**
 * What the document's cover shows: `pending` while what it shows is still in the file, not loaded,
 * so nothing here can draw it; `empty` with nothing on it to frame; otherwise `shown`. A layer
 * chosen as the thumbnail that is not found may be on a page not loaded yet, so the cover waits
 * while any page is; once all are, the layer is gone and the cover page stands in.
 */
function coverState(store: PreviewDocument): 'pending' | 'empty' | 'shown' {
  const { graph } = store
  const chosen = documentThumbnailId(graph)
  const pagesPending = () => graph.getPages().some((page) => store.isPagePending(page.id))
  if (chosen && !graph.getNode(chosen) && pagesPending()) return 'pending'
  const subject = documentThumbnailSubject(graph)
  if (!subject) return 'empty'
  if (store.isPagePending(subject.pageId)) return 'pending'
  const frame = thumbnailFrame(graph, subject.pageId, 1, 1, 'contain', subject.nodeIds)
  return frame ? 'shown' : 'empty'
}

/** Which of the documents the tab has shown its preview is for, changing as another opens. */
export function tabPreviewDocument(store: PreviewDocument): number {
  return previewOf(store)?.value.document ?? 0
}

/** The picture a tab's preview shows, or null before one is drawn or read. */
export function tabPreviewURL(store: PreviewDocument): string | null {
  return previewOf(store)?.value.url ?? null
}

/**
 * Whether the canvas's tiles never hold the cover on its own: a layer chosen as the thumbnail is
 * drawn without its neighbours, a board's tiles carry its dot grid, and a page can be too large
 * for them.
 */
function tilesNeverHoldCover(store: PreviewDocument): boolean {
  const subject = documentThumbnailSubject(store.graph)
  if (!subject) return false
  if (subject.nodeIds !== undefined || resolveEditorProfile(store.state).dotGrid !== null) {
    return true
  }
  const frame = thumbnailFrame(store.graph, subject.pageId, 1, 1)
  return frame !== null && !tilesCanHoldPage(frame.bounds)
}

/**
 * Draws the tab's preview again if its document changed since, while its canvas is there to draw
 * with, and tells whether to ask again because the canvas is not ready to. A page is drawn from
 * the canvas's tiles and never from the scene, which would hold up the window for seconds over a
 * page full of blurs and images: until the tiles hold all of it, or while another page shows, the
 * preview keeps what it has. Only a cover the tiles never hold is drawn from the scene.
 */
export function refreshTabPreview(store: PreviewDocument): boolean {
  const renderer = store.renderer
  if (!renderer || renderer.isDestroyed()) return true
  const preview = previewOf(store)
  const version = store.state.canvasVersion
  if (!preview || preview.value.version === version) return false
  const state = coverState(store)
  // A cover page not loaded yet keeps whatever the preview has, such as the file's own cover.
  if (state === 'pending') return false
  // A document with nothing left to show has no cover, which needs no drawing to know.
  if (state === 'empty') {
    setPreview(preview, { ...preview.value, url: null, version })
    return false
  }
  const cover = tilesNeverHoldCover(store)
    ? drawHomeCardCover(store, renderer)
    : homeCardCoverFromTiles(store)
  if (!cover) return documentThumbnailSubject(store.graph)?.pageId === store.state.currentPageId
  setPreview(preview, { ...preview.value, url: pngURL(cover), version })
  return false
}

/**
 * Reads the cover of a tab's file, as Home lists it, for a tab never drawn since it opened, such
 * as one restored from the last session and not shown yet.
 */
export async function loadTabPreview(store: PreviewDocument): Promise<void> {
  const path = store.getDocumentFilePath()
  const preview = previewOf(store)
  if (!path || !preview || !isBlank(preview)) return
  const { document } = preview.value
  const bytes = await loadRecentFileThumbnail(path).catch(() => null)
  // Drawn meanwhile, the document's own cover wins over the file's; replaced by another document
  // or closed, it keeps nothing.
  const stillWanted =
    previews.get(store) === preview && preview.value.document === document && isBlank(preview)
  if (bytes && stillWanted) {
    setPreview(preview, { url: pngURL(bytes), version: null, document })
  }
}
