import { promiseTimeout } from '@vueuse/core'

import {
  resolveEditorProfile,
  type Editor,
  type EditorProfileInputs,
  type EditorState
} from '@open-pencil/core'
import { documentThumbnailSubject } from '@open-pencil/core/io/formats/fig'

import type { EditorStore } from '@/app/editor/session'
import {
  cacheRecentFileCover,
  drawHomeCardCover,
  loadCachedRecentFileThumbnail,
  homeCardCoverFromTiles
} from '@/app/recent-files'

const WAIT_STEP_MS = 250
const RENDERER_WAIT_STEPS = 240
const SHOWN_TILES_WAIT_STEPS = 20

/** Waits between two checks for the renderer or the tiles; tests step through waits with theirs. */
export type CoverWait = () => Promise<void>

const waitStep: CoverWait = () => promiseTimeout(WAIT_STEP_MS)

export interface CoverDocument
  extends
    Pick<Editor, 'graph' | 'renderer' | 'canvasRenderers'>,
    Pick<EditorStore, 'hasUnsavedChanges'> {
  state: Pick<EditorState, 'currentPageId' | 'canvasVersion'> & EditorProfileInputs
}

type Renderer = NonNullable<CoverDocument['renderer']>

/** Per open `.fig` document, stops listening for its cover page to show. */
const coverThumbnailListeners = new WeakMap<CoverDocument, () => void>()
const coverJobsByPath = new Map<string, { document: CoverDocument; job: Promise<void> }>()
const closedDocuments = new WeakSet<CoverDocument>()

async function waitForRenderer(document: CoverDocument, wait: CoverWait): Promise<Renderer | null> {
  for (
    let step = 0;
    step < RENDERER_WAIT_STEPS && !document.renderer && !closedDocuments.has(document);
    step++
  ) {
    await wait()
  }
  return closedDocuments.has(document) ? null : document.renderer
}

function shownPageMayCoverSavedFile(
  document: CoverDocument,
  renderer: Renderer,
  pageId: string
): boolean {
  return (
    !closedDocuments.has(document) &&
    document.renderer === renderer &&
    !renderer.isDestroyed() &&
    document.state.currentPageId === pageId &&
    !document.hasUnsavedChanges()
  )
}

export async function coverFromShownTiles(
  document: CoverDocument,
  renderer: Renderer,
  pageId: string,
  wait: CoverWait = waitStep
): Promise<Uint8Array | null> {
  for (let step = 0; step < SHOWN_TILES_WAIT_STEPS; step++) {
    if (!shownPageMayCoverSavedFile(document, renderer, pageId)) {
      return null
    }
    const covered = document.canvasRenderers.some((canvas) => canvas.tiledSceneCovered)
    const cover = covered ? homeCardCoverFromTiles(document) : null
    if (cover) {
      return cover
    }
    await wait()
  }
  return null
}

async function cacheOpenedFigCover(
  path: string,
  document: CoverDocument,
  wait: CoverWait
): Promise<void> {
  if (await loadCachedRecentFileThumbnail(path)) {
    return
  }
  // A document without a page has no cover, so it never waits for a renderer, and a cover page
  // not shown is not loaded: showing it caches the cover then.
  const subject = documentThumbnailSubject(document.graph)
  if (!subject || subject.pageId !== document.state.currentPageId) {
    return
  }
  const renderer = await waitForRenderer(document, wait)
  if (!renderer) {
    if (!closedDocuments.has(document)) {
      console.warn('[Recent files] Thumbnail skipped because the renderer was unavailable')
    }
    return
  }
  if (!shownPageMayCoverSavedFile(document, renderer, subject.pageId)) {
    return
  }
  const tilesShowMoreThanCover =
    subject.nodeIds !== undefined || resolveEditorProfile(document.state).dotGrid !== null
  const cover = tilesShowMoreThanCover
    ? drawHomeCardCover(document, renderer)
    : await coverFromShownTiles(document, renderer, subject.pageId, wait)
  if (cover) {
    await cacheRecentFileCover(path, cover)
  }
}

/**
 * Caches the cover of a `.fig` file a tab shows, unless Recent files already has it. Gives the
 * job, which never rejects, or null when a job for the same file still runs in an open tab.
 */
export function refreshOpenedFigCover(
  path: string,
  document: CoverDocument,
  wait: CoverWait = waitStep
): Promise<void> | null {
  const running = coverJobsByPath.get(path)
  const sameFileJobRunsInOpenTab = running !== undefined && !closedDocuments.has(running.document)
  if (sameFileJobRunsInOpenTab) {
    return null
  }
  const entry = {
    document,
    job: cacheOpenedFigCover(path, document, wait)
      .catch((error: unknown) => {
        console.warn('[Recent files] Failed to cache the thumbnail', error)
      })
      .finally(() => {
        if (coverJobsByPath.get(path) === entry) {
          coverJobsByPath.delete(path)
        }
      })
  }
  coverJobsByPath.set(path, entry)
  return entry.job
}

/** Caches a `.fig` file's cover again each time its tab shows the page its thumbnail is on. */
export function watchOpenedFigCover(path: string, store: EditorStore): void {
  coverThumbnailListeners.get(store)?.()
  coverThumbnailListeners.set(
    store,
    // Read as each page shows, since Set as thumbnail can move the thumbnail to another page.
    store.onEditorEvent('page:changed', (pageId) => {
      if (pageId !== documentThumbnailSubject(store.graph)?.pageId) return
      void refreshOpenedFigCover(path, store)
    })
  )
}

/** Stops caching the cover of the document `store` shows, as its tab goes. */
export function forgetOpenedFigCover(store: CoverDocument): void {
  coverThumbnailListeners.get(store)?.()
  coverThumbnailListeners.delete(store)
  closedDocuments.add(store)
}
