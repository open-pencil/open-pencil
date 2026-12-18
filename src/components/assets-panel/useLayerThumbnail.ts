import { shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'

import type { LayerThumbnail } from '@open-pencil/core'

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
  const thumbnail = shallowRef<LayerThumbnail | null>(null)

  watch(
    () => [toValue(nodeId), toValue(size), toValue(active)] as const,
    ([id, longest, watching], _previous, onCleanup) => {
      if (!id || !watching) return
      onCleanup(
        editor.layerThumbnails.watch({ nodeId: id, size: longest }, (drawn) => {
          thumbnail.value = drawn
        })
      )
    },
    { immediate: true }
  )

  return thumbnail
}
