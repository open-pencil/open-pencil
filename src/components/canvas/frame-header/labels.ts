import { computed, type Component } from 'vue'
import IconCircleDot from '~icons/lucide/circle-dot'
import IconDownload from '~icons/lucide/download'
import downloadSVG from '~icons/lucide/download?raw'
import IconEllipsis from '~icons/lucide/ellipsis'
import ellipsisSVG from '~icons/lucide/ellipsis?raw'
import pauseSVG from '~icons/lucide/pause?raw'
import IconPlay from '~icons/lucide/play'
import playSVG from '~icons/lucide/play?raw'
import IconRotateCcw from '~icons/lucide/rotate-ccw'
import rotateCcwSVG from '~icons/lucide/rotate-ccw?raw'
import IconRuler from '~icons/lucide/ruler-dimension-line'
import IconSparkles from '~icons/lucide/sparkles'
import sparklesSVG from '~icons/lucide/sparkles?raw'
import IconSquare from '~icons/lucide/square'
import squareSVG from '~icons/lucide/square?raw'
import IconType from '~icons/lucide/type'

import type { TitleButton, TitleIcons } from '@open-pencil/core/canvas'
import { useMessages } from '@open-pencil/vue/i18n'

import type { FrameHeaderEntry } from '@/app/editor/frame-header/layout'

type LabelledButton = Exclude<TitleButton, 'motion'>

/** Names for everything the header can show; Pause and Play motion depend on the frame. */
export function useFrameHeaderLabels() {
  const editor = useMessages('editor')
  return computed<Record<FrameHeaderEntry | LabelledButton, string>>(() => ({
    name: editor.value.frameName,
    status: editor.value.frameStatus,
    size: editor.value.frameSize,
    play: editor.value.playFrame,
    reset: editor.value.restartFrame,
    stop: editor.value.stopFrame,
    export: editor.value.exportFrame,
    chat: editor.value.addFrameToChat,
    more: editor.value.moreFrameActions
  }))
}

export const frameHeaderIcons: Readonly<Record<FrameHeaderEntry | LabelledButton, Component>> = {
  name: IconType,
  status: IconCircleDot,
  size: IconRuler,
  play: IconPlay,
  reset: IconRotateCcw,
  stop: IconSquare,
  export: IconDownload,
  chat: IconSparkles,
  more: IconEllipsis
}

/** What the canvas draws on each title button: the same Lucide icons, Sparkles marking AI. */
export const frameTitleIcons: TitleIcons = {
  play: playSVG,
  stop: squareSVG,
  motion: pauseSVG,
  reset: rotateCcwSVG,
  export: downloadSVG,
  chat: sparklesSVG,
  more: ellipsisSVG
}
