import { computed } from 'vue'

import { isLottieModified, readLottie } from '@open-pencil/scene-graph/lottie'

import { useUndoBatch } from '#vue/controls/undo-batch/use'
import { useEditor } from '#vue/editor/context'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/**
 * Headless state and actions for the selected Lottie frame: the animation it was imported from,
 * how long it plays, what the import left out, and whether its layers were edited since.
 */
export function useLottie() {
  const editor = useEditor()
  const { selectedNode } = useSelectionState()
  const batch = useUndoBatch(editor.undo, editor.beginInteractiveEdit)

  /** The animation the selected frame was imported from; null for any other layer. */
  const lottie = useSceneComputed(() => {
    const node = selectedNode.value
    return node ? readLottie(node) : null
  })

  /** How long the animation plays, in seconds, as its timeline runs. */
  const duration = useSceneComputed(() => selectedNode.value?.timeline?.duration ?? 0)

  /** The frame's layers or tracks were edited since it was imported; see `isLottieModified`. */
  const modified = useSceneComputed(() => {
    const node = selectedNode.value
    const frame = node && lottie.value ? editor.graph.getNode(node.id) : undefined
    return frame ? isLottieModified(editor.graph, frame) : false
  })

  /** Whether the file the frame came from is still kept, so it can be reset. */
  const canReset = computed(() =>
    lottie.value ? editor.graph.images.has(lottie.value.source) : false
  )

  /** Imports the animation's file again in place of the frame's layers, giving up edits. */
  function reset() {
    const node = selectedNode.value
    if (!node || !lottie.value) return
    batch.flush()
    editor.resetLottie(node.id)
  }

  /** Makes the frame plain layers that are no longer the animation. */
  function detach() {
    const node = selectedNode.value
    if (!node || !lottie.value) return
    batch.flush()
    editor.detachLottie(node.id)
  }

  return { lottie, duration, modified, canReset, reset, detach }
}
