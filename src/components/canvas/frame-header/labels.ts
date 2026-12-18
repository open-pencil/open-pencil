import { computed, type Component } from 'vue'
import IconCircleDot from '~icons/lucide/circle-dot'
import IconDownload from '~icons/lucide/download'
import IconEllipsis from '~icons/lucide/ellipsis'
import IconMessageSquarePlus from '~icons/lucide/message-square-plus'
import IconPlay from '~icons/lucide/play'
import IconRotateCcw from '~icons/lucide/rotate-ccw'
import IconRuler from '~icons/lucide/ruler-dimension-line'
import IconSquare from '~icons/lucide/square'
import IconType from '~icons/lucide/type'

import type { TitleButton } from '@open-pencil/core/canvas'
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
  chat: IconMessageSquarePlus,
  more: IconEllipsis
}
