import { computed, ref } from 'vue'

import { panelNumber } from '@open-pencil/core/geometry'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  keyableAddress,
  keyableValueAt,
  keyframeIndexAt,
  layerTracks,
  type KeyableField
} from '@open-pencil/scene-graph/motion'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import type { EditorStore } from '@/app/editor/active-store'

/** Whether a field has a keyframe at the playhead, is keyed elsewhere, or is not keyed at all. */
export type KeyState = 'on' | 'keyed' | 'off'

/** Whether `field` has a keyframe at `time`, is keyed elsewhere, or is not keyed. */
export function keyStateAt(layer: SceneNode | null, field: KeyableField, time: number): KeyState {
  const address = keyableAddress(field)
  const track = layer ? layerTracks(layer).find(([at]) => at === address)?.[1] : undefined
  if (!track || track.keyframes.length === 0) return 'off'
  return keyframeIndexAt(track.keyframes, time) === -1 ? 'keyed' : 'on'
}

/**
 * A layer's field as Motion shows and keys it: its value at the playhead, scaled for display
 * (opacity and scale as percentages) and rounded as the Design panel rounds it, a draft while the
 * field is scrubbed, and a commit that keys the value at the playhead.
 */
export function useKeyedField(
  store: EditorStore,
  node: () => SceneNode | null,
  field: KeyableField,
  factor = 1
) {
  const draft = ref<number | null>(null)
  const time = computed(() => store.state.motionPlayhead?.time ?? 0)

  // Mid-animation values are rarely round: percentages read whole, the rest to two decimals.
  const round = (shown: number) => (factor === 1 ? panelNumber(shown) : Math.round(shown))
  const value = useSceneComputed(() => {
    const layer = node()
    return layer ? round(keyableValueAt(layer, field, time.value, store.graph) * factor) : 0
  })
  const shown = computed(() => draft.value ?? value.value)

  function update(next: number) {
    draft.value = next
  }

  function commit(next: number) {
    draft.value = null
    const layer = node()
    // A field left as it reads keys nothing: its rounded value is not the one it has.
    if (layer && next !== value.value) store.keyLayerField(layer.id, field, next / factor)
  }

  function cancel() {
    draft.value = null
  }

  return { shown, update, commit, cancel }
}
