import { computed, onScopeDispose, shallowRef, type Ref } from 'vue'
import IconPause from '~icons/lucide/pause'
import IconPlay from '~icons/lucide/play'

import {
  allTitleButtons,
  type PlacedTitleButton,
  type SkiaRenderer,
  type TitleButton
} from '@open-pencil/core/canvas'
import {
  useCanvasTitleButtons,
  type CanvasTitleButtonOptions
} from '@open-pencil/vue/canvas/title-buttons'
import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useMessages } from '@open-pencil/vue/i18n'

import { mentionSelectionInChat } from '@/app/ai/chat/mention-request'
import type { EditorStore } from '@/app/editor/active-store'
import { openSettingsDialog } from '@/app/settings/dialog'
import { appPreferences } from '@/app/settings/preferences/store'

import { frameHeaderIcons, useFrameHeaderLabels } from './labels'

/**
 * The buttons the canvas draws at the right end of frame and component titles, as Settings › Frame
 * header lays them out: what each runs, the menu More and a right-click open, and the name of the
 * one under the pointer.
 */
export function useFrameHeader(
  canvasRef: Ref<HTMLCanvasElement | null>,
  store: EditorStore,
  {
    hitTest,
    hitTestRow,
    getRenderer,
    activate
  }: Pick<CanvasTitleButtonOptions, 'hitTest' | 'hitTestRow'> & {
    /** The canvas's overlay renderer, which knows the buttons it drew last. */
    getRenderer: () => SkiaRenderer | null
    activate: () => void
  }
) {
  const editor = useMessages('editor')
  const labels = useFrameHeaderLabels()
  const { isMobile } = useViewportKind()

  /** The open menu: More's, or Customize alone after a right-click. */
  const menu = shallowRef<{ at: PlacedTitleButton; full: boolean } | null>(null)
  // It opens beside the button where it was, which a pan or zoom moves away from it.
  onScopeDispose(store.onEditorEvent('viewport:changed', () => (menu.value = null)))

  function labelOf(nodeId: string, button: TitleButton): string {
    if (button !== 'motion') return labels.value[button]
    return store.framePlay(nodeId).state === 'playing'
      ? editor.value.pausePreview
      : editor.value.playPreview
  }

  function iconOf(nodeId: string, button: TitleButton) {
    if (button !== 'motion') return frameHeaderIcons[button]
    return store.framePlay(nodeId).state === 'playing' ? IconPause : IconPlay
  }

  /** What each button does on its layer, which a click on it has selected; More opens its menu. */
  const runs: Record<Exclude<TitleButton, 'more'>, (nodeId: string) => void> = {
    play: (nodeId) => store.playFrame(nodeId),
    motion: (nodeId) => store.toggleFrameMotion(nodeId),
    reset: (nodeId) => store.resetFrame(nodeId),
    stop: (nodeId) => store.stopFrame(nodeId),
    export: () => void store.exportSelection(1, 'png'),
    chat: () => mentionSelectionInChat(store, isMobile.value)
  }

  function run(nodeId: string, button: TitleButton) {
    if (button !== 'more') runs[button](nodeId)
  }

  const { hovered, cursor } = useCanvasTitleButtons(canvasRef, store, {
    hitTest,
    hitTestRow,
    onActivate: (at) => {
      activate()
      if (at.button === 'more') menu.value = { at, full: true }
      else run(at.nodeId, at.button)
    },
    onContextMenu: (at) => {
      activate()
      menu.value = { at, full: false }
    }
  })

  /** What More lists: every action the title does not show as a button now. */
  const menuItems = computed(() => {
    const open = menu.value
    if (!open?.full) return []
    const { nodeId } = open.at
    const shownHere = new Set(
      (getRenderer()?.titleHits.buttons ?? [])
        .filter((placed) => placed.nodeId === nodeId)
        .map((placed) => placed.button)
    )
    const { actions } = appPreferences.value.frameHeader
    return allTitleButtons(actions, store.framePlay(nodeId))
      .filter((button) => button !== 'more' && !shownHere.has(button))
      .map((button) => ({ button, label: labelOf(nodeId, button), icon: iconOf(nodeId, button) }))
  })

  const hoveredLabel = computed(() =>
    hovered.value ? labelOf(hovered.value.nodeId, hovered.value.button) : ''
  )

  return {
    cursor,
    hovered,
    hoveredLabel,
    menu,
    menuItems,
    run: (button: TitleButton) => {
      const nodeId = menu.value?.at.nodeId
      if (nodeId) run(nodeId, button)
    },
    customize: () => openSettingsDialog('editor', 'frame-header')
  }
}
