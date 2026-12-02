import { computed, type Ref } from 'vue'

import { AT_PLAYHEAD, type Keyframe } from '@open-pencil/scene-graph/motion'

import type { EditorStore } from '@/app/editor/active-store'

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** `mm:ss:mmm`, as Figma's timecode reads. */
export function formatTimecode(seconds: number): string {
  const ms = Math.round(seconds * 1000)
  return `${pad(Math.floor(ms / 60_000))}:${pad(Math.floor(ms / 1000) % 60)}:${pad(ms % 1000, 3)}`
}

/** The playhead of `frameId`'s timeline: where it stands, whether it plays, and moving it. */
export function useTimelinePlayhead(store: EditorStore, frameId: Ref<string | null>) {
  const time = computed(() => {
    const playhead = store.state.motionPlayhead
    return playhead && playhead.frameId === frameId.value ? playhead.time : 0
  })
  const playing = computed(() => store.state.motionPlayhead?.playing === true)
  const timecode = computed(() => formatTimecode(time.value))

  function seek(seconds: number) {
    if (frameId.value) store.setMotionPlayhead(frameId.value, seconds)
  }

  function togglePlay() {
    if (!frameId.value) return
    if (playing.value) store.pauseMotion()
    else store.playMotion(frameId.value)
  }

  /** Moves to the next keyframe after the playhead, or the one before it. */
  function jump(keyframes: readonly Keyframe[], direction: -1 | 1) {
    const times = keyframes.map((keyframe) => keyframe.time)
    const target =
      direction > 0
        ? times.find((t) => t > time.value + AT_PLAYHEAD)
        : times.findLast((t) => t < time.value - AT_PLAYHEAD)
    if (target !== undefined) seek(target)
  }

  return { time, playing, timecode, seek, togglePlay, jump }
}
