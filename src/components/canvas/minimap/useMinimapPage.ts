import { useTimeoutFn } from '@vueuse/core'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'

import type { EditorState } from '@open-pencil/core'
import {
  computeContentBounds,
  readCachedThumbnail,
  tilesCanHoldPage
} from '@open-pencil/core/io/formats/raster'
import type { Size } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { paintThumbnail } from '@/app/editor/thumbnails/paint'

import type { MinimapTile } from './useMinimapThumbnails'

/** How long the page and the view rest before the picture is taken, and between two tries. */
const REST_MS = 250

/** How long edits that leave no such rest, as an agent's writes, go before a picture is due. */
const EDITING_MS = 1000

/**
 * The whole page as one picture for the minimap, taken from the tiles the canvas has drawn rather
 * than from the scene, whose blurs and images would hold up the window while they are drawn again
 * on the CPU. `size` is the most device pixels it takes, or null to take none. The picture last
 * taken of the page stays until the tiles hold the page as it is now. `unpictured` tells that
 * they never will, as the page draws more than they can hold or its layers draw nothing.
 */
export function useMinimapPage(
  store: EditorStore,
  view: () => EditorState,
  size: () => Size | null
) {
  const taken = shallowRef<{ pageId: string; picture: MinimapTile } | null>(null)

  /** The page last measured to have no picture in the tiles, however long they are drawn. */
  const unpicturedPageId = ref<string | null>(null)
  // Only for the page measured: another one waits for its own picture rather than draw its layers.
  const unpictured = computed(() => unpicturedPageId.value === view().currentPageId)
  let measured = false
  let empty = false

  /** Measures all the page draws, which walks every layer, so only once each time it rests. */
  function measure(): void {
    if (measured) return
    measured = true
    const { graph } = store
    const { currentPageId } = view()
    const bounds = computeContentBounds(graph, graph.getNode(currentPageId)?.childIds ?? [])
    empty = bounds === null
    const drawsNothing =
      bounds !== null && (bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY)
    const hasNoPicture = bounds !== null && (drawsNothing || !tilesCanHoldPage(bounds))
    unpicturedPageId.value = hasNoPicture ? currentPageId : null
  }

  /** Whether there is nothing left to wait for. */
  function take(): boolean {
    const wanted = size()
    if (!wanted) return true
    measure()
    return empty || unpictured.value || takePicture(wanted)
  }

  /** Takes the picture if the tiles hold the page as it is now. */
  function takePicture(wanted: Size): boolean {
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
      unpicturedPageId.value = null
      return true
    }
    return false
  }

  const { start: takeOnceRested } = useTimeoutFn(
    () => {
      if (take()) stopEditing()
      else takeOnceRested()
    },
    REST_MS,
    { immediate: false }
  )

  // While edits go on, the tiles hold the whole page only from the frame that finishes its copy
  // until the next edit, so once a picture is due each frame is asked for one.
  let due = false
  const editing = useTimeoutFn(
    () => {
      due = true
    },
    EDITING_MS,
    { immediate: false }
  )
  function stopEditing(): void {
    editing.stop()
    due = false
  }
  onScopeDispose(
    store.onEditorEvent('canvas:drawn', () => {
      if (!due) return
      const wanted = size()
      // Edits can make a page measured as too large fit, so the tiles are asked all the same.
      if (!wanted || takePicture(wanted)) due = false
    })
  )
  watch(
    () => store.state.canvasVersion,
    () => {
      if (!due && !editing.isPending.value) editing.start()
    }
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
    () => {
      measured = false
      takeOnceRested()
    },
    { immediate: true }
  )

  // Another document's page can have the same ID, and must not show this one's picture.
  onScopeDispose(
    store.onEditorEvent('graph:replaced', () => {
      taken.value = null
      unpicturedPageId.value = null
      measured = false
      takeOnceRested()
    })
  )

  const picture = computed(() =>
    taken.value?.pageId === view().currentPageId ? taken.value.picture : null
  )
  return { picture, unpictured }
}
