<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, onScopeDispose, toRaw, watch, type Component } from 'vue'
import IconPause from '~icons/lucide/pause'
import IconPlay from '~icons/lucide/play'

import {
  hasNameTitle,
  labelScreenMatrix,
  TITLE_ACTION_SIZE,
  titleActionsShown,
  titlePlacement,
  type TitleActions
} from '@open-pencil/core/canvas'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useMessages } from '@open-pencil/vue/i18n'

import { mentionSelectionInChat } from '@/app/ai/chat/mention-request'
import { useEditorStore } from '@/app/editor/active-store'
import {
  frameHeaderButtons,
  placeFrameHeaderButtons,
  type FrameHeaderButton,
  type FramePlayStatus
} from '@/app/editor/frame-header/layout'
import { openSettingsDialog } from '@/app/settings/dialog'
import { appPreferences } from '@/app/settings/preferences/store'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import theme from '@/theme/canvas/frame-header'

import { frameHeaderIcons, useFrameHeaderLabels } from './labels'

/**
 * The buttons at the right end of the selected frame's title, as Settings › Frame header lays
 * them out. The canvas draws the title itself and cuts it short to leave them room.
 */
const { view, hidden = false } = defineProps<{
  /** The pan and zoom the canvas was last drawn with, which the buttons follow. */
  view: ViewportTransform
  /** Whether a field renaming the frame has its title's place now. */
  hidden?: boolean
}>()

const store = useEditorStore()
const { isMobile } = useViewportKind()
const editor = useMessages('editor')
const settings = useMessages('settings')
const labels = useFrameHeaderLabels()
const menu = useMenuUI({ content: 'min-w-44', item: 'justify-start gap-2' })

/** The only selected layer, when the canvas names it above itself. */
const frame = computed(() => {
  void store.state.sceneVersion
  if (store.state.selectedIds.size !== 1) return null
  const [id] = store.state.selectedIds
  const node = store.graph.getNode(id)
  if (!node?.visible || store.graph.pageOf(id) !== store.state.currentPageId) return null
  return hasNameTitle(node, store.graph.getNode(node.parentId ?? '')?.type) ? node : null
})

const play = computed<FramePlayStatus>(() => {
  void store.state.sceneVersion
  const id = frame.value?.id
  if (!id) return { playable: false, state: null }
  return { playable: store.canPlayFrame(id), state: store.framePlayState(id) }
})

const layout = computed(() => appPreferences.value.frameHeader)
const count = computed(() =>
  frame.value ? frameHeaderButtons(layout.value, play.value).length : 0
)

// The canvas leaves the buttons room in the title it draws.
let reserved: TitleActions | null = null
watch(
  () => [frame.value?.id, count.value] as const,
  ([nodeId, count]) => {
    reserved = nodeId && count > 0 ? { nodeId, count } : null
    store.state.titleActions = reserved
    store.requestRepaint()
  },
  { immediate: true }
)
onScopeDispose(() => {
  // Another pane's header may have reserved its own room before this one goes.
  if (toRaw(store.state.titleActions) === reserved) store.state.titleActions = null
})

/** The title's place on screen; a frame being dragged moves before the document changes. */
const placement = computed(() => {
  void store.state.renderVersion
  const node = frame.value && store.graph.getNode(frame.value.id)
  if (!node) return null
  const title = titlePlacement(node, store.graph, store.state.rotationPreview)
  const [a, c, x, b, d, y] = labelScreenMatrix(title, view)
  return { width: title.width * view.zoom, transform: `matrix(${[a, b, c, d, x, y].join(', ')})` }
})

const buttons = computed(() =>
  placeFrameHeaderButtons(
    layout.value,
    play.value,
    titleActionsShown(placement.value?.width ?? 0, count.value)
  )
)

const styles = tv(theme)()

function labelOf(button: FrameHeaderButton): string {
  if (button !== 'motion') return labels.value[button]
  return play.value.state === 'playing' ? editor.value.pausePreview : editor.value.playPreview
}

function iconOf(button: FrameHeaderButton): Component {
  if (button !== 'motion') return frameHeaderIcons[button]
  return play.value.state === 'playing' ? IconPause : IconPlay
}

function run(button: FrameHeaderButton) {
  const id = frame.value?.id
  if (!id) return
  if (button === 'play') store.playFrame(id)
  else if (button === 'motion') store.toggleFrameMotion(id)
  else if (button === 'reset') store.resetFrame(id)
  else if (button === 'stop') store.stopFrame(id)
  else if (button === 'export') void store.exportSelection(1, 'png')
  else if (button === 'chat') mentionSelectionInChat(store, isMobile.value)
}

const customize = () => openSettingsDialog('editor', 'frame-header')
</script>

<template>
  <div
    v-if="frame && placement && !hidden && buttons.shown.length > 0"
    :class="styles.line()"
    :style="{ width: `${placement.width}px`, transform: placement.transform }"
  >
    <AppContextMenuRoot>
      <AppContextMenuTrigger as-child>
        <div
          :class="styles.bar()"
          role="toolbar"
          :aria-label="editor.frameHeader({ frame: frame.name })"
          :style="{ fontSize: `${TITLE_ACTION_SIZE}px` }"
          data-canvas-overlay
          data-test-id="frame-header"
          @contextmenu.stop
        >
          <template v-for="button in buttons.shown" :key="button">
            <AppDropdownMenuRoot v-if="button === 'more'" :modal="false">
              <Tip as-child :label="labels.more">
                <DropdownMenuTrigger as-child>
                  <button type="button" :class="styles.button()" :aria-label="labels.more">
                    <icon-lucide-ellipsis :class="styles.icon()" />
                  </button>
                </DropdownMenuTrigger>
              </Tip>
              <DropdownMenuPortal>
                <DropdownMenuContent :class="menu.content" align="end" :side-offset="4">
                  <MenuScrollArea>
                    <DropdownMenuItem
                      v-for="item in buttons.menu"
                      :key="item"
                      :class="menu.item"
                      @select="run(item)"
                    >
                      <component :is="iconOf(item)" :class="menu.icon" />
                      {{ labelOf(item) }}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator v-if="buttons.menu.length > 0" :class="menu.separator" />
                    <DropdownMenuItem :class="menu.item" @select="customize">
                      <icon-lucide-sliders-horizontal :class="menu.icon" />
                      {{ settings.customizeFrameHeader }}
                    </DropdownMenuItem>
                  </MenuScrollArea>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </AppDropdownMenuRoot>
            <Tip v-else as-child :label="labelOf(button)">
              <button
                type="button"
                :class="styles.button()"
                :aria-label="labelOf(button)"
                @click="run(button)"
              >
                <component :is="iconOf(button)" :class="styles.icon()" />
              </button>
            </Tip>
          </template>
        </div>
      </AppContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent :class="menu.content">
          <ContextMenuItem :class="menu.item" @select="customize">
            <icon-lucide-sliders-horizontal :class="menu.icon" />
            {{ settings.customizeFrameHeader }}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuPortal>
    </AppContextMenuRoot>
  </div>
</template>
