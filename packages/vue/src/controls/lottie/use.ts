import { computed } from 'vue'

import {
  lottieDuration,
  readLottiePaints,
  withLottiePaints,
  type LottiePaint
} from '@open-pencil/scene-graph/lottie'

import { useEditor } from '#vue/editor/context'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/**
 * Headless state and actions for the Lottie animation the selected layer plays: what the file
 * is, and how it plays on its frame's timeline. A layer with several plays the first.
 */
export function useLottie() {
  const editor = useEditor()
  const { selectedNode } = useSelectionState()

  /** The selected layer's animation, or null for a layer that plays none. */
  const animation = useSceneComputed(() => {
    const node = selectedNode.value
    return node ? (readLottiePaints(node).at(0) ?? null) : null
  })

  /** How long the animation plays once, in seconds, at its own speed. */
  const duration = computed(() => (animation.value ? lottieDuration(animation.value) : 0))
  const loop = computed(() => animation.value?.loop !== false)
  const speed = computed(() => animation.value?.speed ?? 1)
  const start = computed(() => animation.value?.start ?? 0)

  /** Sets how the animation plays, in the entry its layer keeps for it, as one undo step. */
  function set(playback: Partial<Pick<LottiePaint, 'loop' | 'speed' | 'start'>>) {
    const node = selectedNode.value
    const current = animation.value
    if (!node || !current) return
    editor.updateNodeWithUndo(
      node.id,
      {
        pluginData: withLottiePaints(
          node,
          [...node.fills, ...node.strokes],
          [{ ...current, ...playback }]
        )
      },
      'Change Lottie playback'
    )
  }

  return {
    animation,
    duration,
    loop,
    speed,
    start,
    setLoop: (value: boolean) => set({ loop: value }),
    setSpeed: (value: number) => set({ speed: value }),
    setStart: (value: number) => set({ start: value })
  }
}
