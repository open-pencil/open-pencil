import { useRafFn } from '@vueuse/core'
import { watch } from 'vue'

import {
  liveFrames,
  previewMoving,
  previewSeconds,
  type Editor,
  type LiveInputs
} from '@open-pencil/core'

/**
 * Redraws a canvas each frame while a timeline plays on it. The editor does so for the view being
 * worked in; a split pane beside it has runs of its own, which play on while another pane is used.
 */
export function useTimelinePlayback(
  editor: Editor,
  getView: () => LiveInputs,
  markDirty: () => void
) {
  const { pause, resume } = useRafFn(
    () => {
      // Once more after the last timeline ended, so the canvas shows where it did.
      markDirty()
      if (
        !previewMoving(editor.graph, liveFrames(editor.graph, getView()).frames, previewSeconds())
      )
        pause()
    },
    { immediate: false }
  )
  watch(
    () => {
      const { frames } = liveFrames(editor.graph, getView())
      return frames.length === 0
        ? null
        : [
            getView().sceneVersion,
            ...frames.map(({ frameId, motion }) =>
              [frameId, motion.startedAt, motion.pausedAt].join(':')
            )
          ].join('\n')
    },
    (playing) => (playing === null ? pause() : resume()),
    { immediate: true }
  )
}
