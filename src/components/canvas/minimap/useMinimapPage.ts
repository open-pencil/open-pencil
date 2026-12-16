import { useTimeoutFn } from '@vueuse/core'
import { computed, shallowRef, watch } from 'vue'

import type { EditorState } from '@open-pencil/core'
import { readCachedThumbnail } from '@open-pencil/core/io/formats/raster'
import type { Size } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { paintThumbnail } from '@/app/editor/thumbnails/paint'

import type { MinimapTile } from './useMinimapThumbnails'

/** How long the page and the view rest before the picture is taken, and between two tries. */
const REST_MS = 250

/**
 * The whole page as one picture for the minimap, taken from the tiles the canvas has drawn rather
 * than from the scene, whose blurs and images would hold up the window while they are drawn again
 * on the CPU. `size` is the most device pixels it takes, or null to take none. The picture last
 * taken of the page stays until the tiles hold the page as it is now.
 */
export function useMinimapPage(
  store: EditorStore,
  view: () => EditorState,
  size: () => Size | null
) {
  const taken = shallowRef<{ pageId: string; picture: MinimapTile } | null>(null)

  /** Whether there is nothing left to wait for. */
  function take(): boolean {
    const wanted = size()
    if (!wanted) return true
    const pageId = view().currentPageId
    for (const renderer of store.canvasRenderers) {
      const thumbnail = readCachedThumbnail(
        renderer,
        store.graph,
        pageId,
        wanted,
        store.state.canvasVersion
      )
      if (!thumbnail) continue
      const canvas = document.createElement('canvas')
      paintThumbnail(canvas, thumbnail.pixels)
      taken.value = { pageId, picture: { thumbnail, canvas } }
      return true
    }
    return false
  }

  const { start: takeOnceRested } = useTimeoutFn(
    () => {
      if (!take()) takeOnceRested()
    },
    REST_MS,
    { immediate: false }
  )

  watch(
    () => {
      const { currentPageId, panX, panY, zoom } = view()
      const wanted = size()
      return [
        currentPageId,
        panX,
        panY,
        zoom,
        store.state.canvasVersion,
        wanted?.width,
        wanted?.height
      ]
    },
    () => takeOnceRested(),
    { immediate: true }
  )

  return computed(() => (taken.value?.pageId === view().currentPageId ? taken.value.picture : null))
}
