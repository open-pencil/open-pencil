import { computed, onScopeDispose, shallowRef, triggerRef, watch, type ComputedRef } from 'vue'

import type { LayerThumbnail, LayerThumbnailRequest } from '@open-pencil/core'

import type { EditorStore } from '@/app/editor/active-store'
import { paintThumbnail } from '@/app/editor/thumbnails/paint'

/** A layer as the minimap draws it: its thumbnail, painted on a canvas ready to be scaled. */
export interface MinimapTile {
  thumbnail: LayerThumbnail
  canvas: HTMLCanvasElement
}

/**
 * Watches the thumbnails `requests` ask for in the editor's shared thumbnails. A layer keeps the
 * tile last drawn while a new size is drawn; null when it draws nothing. Ready once every layer
 * asked for was drawn at least once.
 */
export function useMinimapThumbnails(
  store: EditorStore,
  requests: ComputedRef<readonly LayerThumbnailRequest[]>
) {
  const tiles = shallowRef(new Map<string, MinimapTile | null>())
  const watches = new Map<string, { size: number; stop: () => void }>()

  function receive(nodeId: string, thumbnail: LayerThumbnail | null) {
    const previous = tiles.value.get(nodeId)
    if (!thumbnail) {
      tiles.value.set(nodeId, null)
    } else {
      // A canvas keeps the color space it was first drawn in.
      const canvas =
        previous?.thumbnail.pixels.colorSpace === thumbnail.pixels.colorSpace
          ? previous.canvas
          : document.createElement('canvas')
      paintThumbnail(canvas, thumbnail.pixels)
      tiles.value.set(nodeId, { thumbnail, canvas })
    }
    triggerRef(tiles)
  }

  watch(
    requests,
    (next) => {
      const wanted = new Map(next.map(({ nodeId, size }) => [nodeId, size]))
      for (const [nodeId, current] of watches) {
        if (wanted.get(nodeId) === current.size) continue
        current.stop()
        watches.delete(nodeId)
        if (!wanted.has(nodeId)) tiles.value.delete(nodeId)
      }
      for (const [nodeId, size] of wanted) {
        if (watches.has(nodeId)) continue
        const stop = store.layerThumbnails.watch({ nodeId, size }, (thumbnail) =>
          receive(nodeId, thumbnail)
        )
        watches.set(nodeId, { size, stop })
      }
      triggerRef(tiles)
    },
    { immediate: true }
  )

  onScopeDispose(() => {
    for (const { stop } of watches.values()) stop()
    watches.clear()
  })

  const ready = computed(() => requests.value.every(({ nodeId }) => tiles.value.has(nodeId)))

  return { tiles, ready }
}
