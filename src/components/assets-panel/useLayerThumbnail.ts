import { shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'

import type { RasterPixels } from '@open-pencil/core/io/formats/raster'

import { useEditorStore } from '@/app/editor/active-store'

/**
 * A layer's thumbnail from the editor's shared thumbnails, its longest side `size` pixels, while
 * `active` holds; the last one drawn stays meanwhile. Null when the layer draws nothing.
 */
export function useLayerThumbnail(
  nodeId: MaybeRefOrGetter<string | undefined>,
  size: MaybeRefOrGetter<number>,
  active: MaybeRefOrGetter<boolean>
) {
  const editor = useEditorStore()
  const pixels = shallowRef<RasterPixels | null>(null)

  watch(
    () => [toValue(nodeId), toValue(size), toValue(active)] as const,
    ([id, longest, watching], _previous, onCleanup) => {
      if (!id || !watching) return
      onCleanup(
        editor.layerThumbnails.watch({ nodeId: id, size: longest }, (drawn) => {
          pixels.value = drawn
        })
      )
    },
    { immediate: true }
  )

  return pixels
}

/** Puts `pixels` on `canvas`, sized to them, in the color space they are in. */
export function paintThumbnail(canvas: HTMLCanvasElement, pixels: RasterPixels): void {
  const { width, height, data, colorSpace } = pixels
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { colorSpace })
  if (!context) return
  context.putImageData(
    new ImageData(new Uint8ClampedArray(data), width, height, { colorSpace }),
    0,
    0
  )
}
