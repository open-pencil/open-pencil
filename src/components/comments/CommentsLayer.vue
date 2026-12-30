<script setup lang="ts">
import { useElementSize, useEventListener } from '@vueuse/core'
import { meanBy } from 'es-toolkit'
import { ContextMenuContent, ContextMenuPortal, PopoverContent, PopoverPortal } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'

import { ZOOM_MAX } from '@open-pencil/core/constants'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import type { CommentThread } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { useMessages } from '@open-pencil/vue/i18n'

import { commentPreview } from '@/app/comments/format'
import { spreadPins } from '@/app/comments/spread'
import { useComments } from '@/app/comments/use'
import { useActiveEditorStoreRef, useEditorStore } from '@/app/editor/active-store'
import { animationsEnabled } from '@/app/shell/motion'
import { isTabLeave } from '@/app/shell/tab-leave'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { COMMENT_PIN_SIZE } from '@/theme/comments'

import { useCommentAuthor } from './author'
import CommentActionsMenu from './CommentActionsMenu.vue'
import CommentComposer from './CommentComposer.vue'
import CommentPin from './CommentPin.vue'
import CommentThreadCard from './CommentThreadCard.vue'
import { comments as commentsTheme } from './ui'
import { clusterView, usePinClusters, type PinCluster } from './usePinClusters'
import { usePinDrag } from './usePinDrag'

const { canvasEl, drawn = null } = defineProps<{
  canvasEl: HTMLCanvasElement | null
  /**
   * The pan and zoom of the canvas's last drawn frame. Pins follow it rather than the live view,
   * which runs ahead of the drawing while panning fast, as preview islands do.
   */
  drawn?: ViewportTransform | null
}>()

/** Room between a card and its pin's bubble. */
const CARD_GAP = 8

const store = useEditorStore()
const comments = useComments()
const { canComment } = comments

/** Whether the open thread's reply may be deleted here. */
function canDeleteReply(replyId: string): boolean {
  const thread = activePin.value?.thread
  return !!thread && comments.canDelete(thread.id, replyId)
}

/** What a pin says to assistive technology: who wrote what, and whether it is new to you. */
function pinLabel(thread: CommentThread): string {
  const label = `${author.name(thread.author)}: ${commentPreview(thread.text)}`
  return comments.isUnread(thread.id) ? `${messages.value.unread}, ${label}` : label
}
const messages = useMessages('comments')
const author = useCommentAuthor()
const menuCls = useMenuUI({ content: 'min-w-40' })
const ui = commentsTheme()
const threadCls = usePopoverUI({ content: ui.card() })
const draftCls = usePopoverUI({ content: ui.draftCard() })
const { activeThreadId, draft, showOnCanvas, listShowResolved, expandedCluster } = comments
const activeStore = useActiveEditorStoreRef()
const ownsComments = computed(() => activeStore.value === store)
const commenting = computed(() => store.state.activeTool === 'COMMENT')

const { draftText, draftPicked } = comments

const draftComposer = useTemplateRef<{ focus: () => void }>('draftComposer')
const threadCard = useTemplateRef<{ focus: () => void }>('threadCard')

// Picking another tool drops a comment that was never sent, as in Figma.
watch(commenting, (on) => {
  if (!on) draft.value = null
})

const placement = computed<ViewportTransform>(() => drawn ?? store.state)

/** A canvas point in the pins' layer, which panning moves as a whole. */
function toLayer(at: Vector) {
  return { left: at.x * placement.value.zoom, top: at.y * placement.value.zoom }
}

function toScreen(at: Vector) {
  const { left, top } = toLayer(at)
  return { left: left + placement.value.panX, top: top + placement.value.panY }
}

const pinsLayer = useTemplateRef<HTMLElement>('pinsLayer')
const { width, height } = useElementSize(() => canvasEl)
// Keep the members mounted until their shared exit animation ends.
const closing = shallowRef<ReadonlySet<string> | null>(null)
const returning = shallowRef<string | null>(null)

function collapsePins() {
  if (ownsComments.value) expandedCluster.value = null
  closing.value = null
  returning.value = null
}
watch(
  [expandedCluster, animationsEnabled],
  ([group, animate], [previous]) => {
    closing.value = !group && ownsComments.value && animate ? previous : null
    returning.value = null
  },
  { flush: 'sync' }
)
watch([() => placement.value.zoom, () => store.state.currentPageId, showOnCanvas], collapsePins)

function finishFold() {
  if (!closing.value) return
  returning.value = [...closing.value].join(' ')
  closing.value = null
}

const pinDrag = usePinDrag({
  zoom: () => store.state.zoom,
  onDrop(id, at) {
    collapsePins()
    comments.movePin(id, at)
  },
  onClick: comments.toggleThread
})

// Pins show unless View → Comments hid them; the Comment tool always shows them, as in Figma.
const visibleThreads = computed(() => {
  if (!ownsComments.value || (!showOnCanvas.value && !commenting.value)) return []
  return comments.threads.value.filter(
    (thread) =>
      !thread.deleted &&
      thread.pageId === store.state.currentPageId &&
      (!thread.resolved || listShowResolved.value)
  )
})

// Only screen offsets are temporary. Follow the layer even while the pins are spread.
const spread = computed(() => {
  const group = expandedCluster.value ?? closing.value
  if (!group) return null
  // Layers move without the comment changing; re-place pins on every scene change.
  void store.state.sceneVersion
  const members = visibleThreads.value.filter((thread) => group.has(thread.id))
  if (members.length < 2) return null
  const half = COMMENT_PIN_SIZE / 2
  const anchors = members.map((thread) => toScreen(comments.pinPosition(thread)))
  const center = {
    x: meanBy(anchors, (p) => p.left) + half,
    y: meanBy(anchors, (p) => p.top) - half
  }
  const points = spreadPins(members.length, center, { width: width.value, height: height.value })
  const { panX, panY, zoom } = placement.value
  return new Map(
    members.map(({ id }, index) => {
      const { x, y } = points[index]
      return [
        id,
        {
          shift: { x: center.x - x, y: center.y - y },
          at: { x: (x - half - panX) / zoom, y: (y + half - panY) / zoom }
        }
      ]
    })
  )
})

watch(spread, async (positions) => {
  if (positions) return
  if (expandedCluster.value || closing.value) collapsePins()
  const member = pinsLayer.value?.querySelector<HTMLElement>('[data-spread]:focus')
  const id = member?.dataset.threadId
  if (!id) return
  await nextTick()
  focusPinOrCluster(id)
})

const pins = computed(() => {
  void store.state.sceneVersion
  return visibleThreads.value.map((thread) => {
    const dragged = pinDrag.draggedTo(thread.id)
    const spreadAt = spread.value?.get(thread.id)
    const at = dragged ?? spreadAt?.at ?? comments.pinPosition(thread)
    const dragging = dragged !== null
    const standalone =
      !!spreadAt || pinDrag.pressed(thread.id) || dragging || thread.id === activeThreadId.value
    return { thread, at, dragging, standalone, shift: spreadAt?.shift, ...toLayer(at) }
  })
})

const { pins: shownPins, clusters } = usePinClusters(pins)
type CommentCluster = PinCluster<(typeof pins.value)[number]>

function focusPinOrCluster(threadId: string) {
  // Removing the focused button drops focus to the page. Respect any other focus move.
  if (document.activeElement && document.activeElement !== document.body) return
  const id = CSS.escape(threadId)
  pinsLayer.value
    ?.querySelector<HTMLElement>(`[data-thread-id="${id}"], [data-cluster~="${id}"]`)
    ?.focus({ preventScroll: true })
}

function openCluster(event: MouseEvent, cluster: CommentCluster) {
  const button = event.currentTarget
  if (button instanceof HTMLElement && document.activeElement === button) {
    handFocusOnSplit(button, cluster)
  }
  if (needsSpread(cluster)) {
    expandedCluster.value = new Set(cluster.pins.map((pin) => pin.thread.id))
    return
  }
  const { bounds, maxZoom } = clusterView(cluster)
  store.zoomToBounds(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height, {
    maxZoom
  })
}

/**
 * Moves focus from a cluster to its first pin once the cluster is gone, which can be a drawn
 * frame later; focus the user moved elsewhere in the meantime stays where they put it.
 */
let pendingHandoff: (() => void) | null = null
onBeforeUnmount(() => pendingHandoff?.())

function handFocusOnSplit(button: HTMLElement, cluster: PinCluster<{ thread: { id: string } }>) {
  pendingHandoff?.()
  const stop = watch(
    clusters,
    (next) => {
      if (next.some((other) => other.key === cluster.key)) {
        if (document.activeElement !== button) pendingHandoff?.()
        return
      }
      pendingHandoff?.()
      focusPinOrCluster(cluster.pins[0].thread.id)
    },
    { flush: 'post' }
  )
  pendingHandoff = () => {
    stop()
    pendingHandoff = null
  }
}

/** Coincident pins never part. At the zoom limit even distinct pins can still overlap. */
function needsSpread(cluster: CommentCluster) {
  const first = cluster.pins[0].at
  return (
    cluster.pins.length === 2 ||
    placement.value.zoom >= ZOOM_MAX ||
    cluster.pins.every(({ at }) => at.x === first.x && at.y === first.y)
  )
}

/**
 * Whether the open card and draft are this document's: the comments follow the tab in front, so an
 * editor kept for a tab in the back never shows them, even on a page with the same ID.
 */
const activePin = computed(() =>
  ownsComments.value ? pins.value.find((pin) => pin.thread.id === activeThreadId.value) : undefined
)
const draftAt = computed(() =>
  ownsComments.value && draft.value && draft.value.pageId === store.state.currentPageId
    ? draft.value
    : null
)
const draftPlace = computed(() => draftAt.value && toLayer(draftAt.value))

// The card sits beside the pin's bubble, which rises above and right of the commented spot,
// on whichever side has room; the bubble's box is what it keeps clear of.
const cardAnchor = computed(() => activePin.value?.at ?? draftAt.value ?? null)
const cardReference = computed(() => {
  const at = cardAnchor.value
  const canvas = canvasEl
  if (!at || !canvas) return null
  const { left, top } = toScreen(at)
  return {
    getBoundingClientRect() {
      const rect = canvas.getBoundingClientRect()
      return new DOMRect(
        rect.left + left,
        rect.top + top - COMMENT_PIN_SIZE,
        COMMENT_PIN_SIZE,
        COMMENT_PIN_SIZE
      )
    }
  }
})

function placeDraft(event: PointerEvent) {
  if (event.button === 0 && expandedCluster.value) {
    expandedCluster.value = null
    comments.closeCard()
    return
  }
  if (!commenting.value || event.button !== 0 || !canvasEl) return
  event.preventDefault()
  // With a card open, a click on the canvas only closes it, as in Figma.
  if (comments.closeCard()) return
  const rect = canvasEl.getBoundingClientRect()
  const at = store.screenToCanvas(event.clientX - rect.left, event.clientY - rect.top)
  comments.startDraft({ pageId: store.state.currentPageId, ...at })
  draftText.value = ''
}

// The canvas places drafts itself, so its other buttons keep panning and opening the layer menu.
useEventListener(() => canvasEl, 'pointerdown', placeDraft)

// Scrolling and zooming keep working over pins and while placing comments, as in Figma.
function forwardWheel(event: WheelEvent) {
  if (!canvasEl) return
  event.preventDefault()
  canvasEl.dispatchEvent(new WheelEvent('wheel', event))
}

function postDraft(text: string) {
  comments.addThread(text)
  draftText.value = ''
}

function focusCard() {
  const card = draftAt.value ? draftComposer.value : threadCard.value
  card?.focus()
}

function onCardOpen(event: Event) {
  event.preventDefault()
  focusCard()
}

// The card stays open when a sent comment becomes its thread or another pin is picked.
const cardKey = computed(() => (draftAt.value ? 'draft' : (activePin.value?.thread.id ?? null)))
watch(cardKey, (key) => key && focusCard(), { flush: 'post' })

/**
 * Leaving the tab does not close the card, by a shortcut or a click on the tab bar: the comments
 * follow the tab in front, which parks this tab's open card and its unsent text until it is back.
 */
function keepThroughTabLeave(event: CustomEvent<{ originalEvent: Event }>) {
  const outside = event.detail.originalEvent
  // A press on a tab moves focus there too, which would close the card just the same.
  const onTabBar =
    outside.target instanceof Element && outside.target.closest('[data-slot="tab-bar"]')
  if (isTabLeave(outside) || onTabBar) event.preventDefault()
}

function closeCard() {
  comments.closeCard()
}
</script>

<template>
  <!-- Right-clicks here belong to comments, not to the canvas layer menu underneath; scrolling
       and zooming over pins or while placing comments still reach the canvas. -->
  <div :class="ui.layer()" data-canvas-overlay="comments" @contextmenu.stop @wheel="forwardWheel">
    <div
      ref="pinsLayer"
      :class="ui.pins()"
      :style="{ transform: `translate(${placement.panX}px, ${placement.panY}px)` }"
    >
      <!-- Before the pins, so an open or dragged pin a cluster sits over stays on top. -->
      <button
        v-for="cluster in clusters"
        :key="cluster.key"
        type="button"
        :class="ui.cluster()"
        :style="{ left: `${cluster.left}px`, top: `${cluster.top}px` }"
        :aria-label="messages.clusterCount({ count: cluster.pins.length })"
        :data-cluster="cluster.key"
        :data-returning="returning === cluster.key || undefined"
        data-slot="comment-cluster"
        @animationend.self="returning = null"
        @pointerdown.stop
        @mousedown.prevent
        @click.stop="openCluster($event, cluster)"
      >
        {{ cluster.pins.length }}
      </button>

      <AppContextMenuRoot v-for="pin in shownPins" :key="pin.thread.id" :modal="false">
        <AppContextMenuTrigger as-child>
          <CommentPin
            :author="author.name(pin.thread.author)"
            :color="pin.thread.authorColor"
            :text="pin.thread.text"
            :at="pin.thread.createdAt"
            :active="activeThreadId === pin.thread.id"
            :resolved="pin.thread.resolved"
            :dragging="pin.dragging"
            :unread="comments.isUnread(pin.thread.id)"
            :data-spread="pin.shift ? (closing ? 'closing' : 'open') : undefined"
            :style="{
              left: `${pin.left}px`,
              top: `${pin.top}px`,
              '--pin-x': `${pin.shift?.x ?? 0}px`,
              '--pin-y': `${pin.shift?.y ?? 0}px`
            }"
            :aria-label="pinLabel(pin.thread)"
            :data-thread-id="pin.thread.id"
            @animationend.self="finishFold"
            @pointerdown.stop="pinDrag.start($event, pin.thread.id, pin.at)"
            @pointermove="pinDrag.move"
            @pointerup="pinDrag.end"
            @pointercancel="pinDrag.end"
            @lostpointercapture="pinDrag.end"
            @click.stop="pinDrag.click($event, pin.thread.id)"
          />
        </AppContextMenuTrigger>
        <ContextMenuPortal>
          <ContextMenuContent :class="menuCls.content">
            <MenuScrollArea>
              <CommentActionsMenu :thread="pin.thread" kind="context" show-hide />
            </MenuScrollArea>
          </ContextMenuContent>
        </ContextMenuPortal>
      </AppContextMenuRoot>

      <CommentPin
        v-if="draftPlace"
        draft
        :style="{ left: `${draftPlace.left}px`, top: `${draftPlace.top}px` }"
        aria-hidden="true"
        tabindex="-1"
      />
    </div>

    <AppPopoverRoot
      :open="!!cardReference && (!!activePin || !!draftAt)"
      @update:open="(open: boolean) => !open && closeCard()"
    >
      <PopoverPortal>
        <PopoverContent
          v-if="cardReference"
          :reference="cardReference"
          side="right"
          :align="draftAt ? 'center' : 'start'"
          :side-offset="CARD_GAP"
          :collision-padding="8"
          :class="draftAt ? draftCls.content : threadCls.content"
          data-canvas-obstacle
          @open-auto-focus="onCardOpen"
          @interact-outside="keepThroughTabLeave"
        >
          <!-- One composer per draft, so the picks it holds are always its own draft's. -->
          <CommentComposer
            v-if="draftAt"
            ref="draftComposer"
            :key="`${draftAt.pageId}:${draftAt.x}:${draftAt.y}`"
            v-model="draftText"
            v-model:picked="draftPicked"
            bare
            :label="messages.addComment"
            :mentionable="comments.mentionable"
            @submit="postDraft"
            @cancel="closeCard"
          />
          <CommentThreadCard
            v-else-if="activePin"
            ref="threadCard"
            :draft="comments.replyDraftOf(activePin.thread.id)"
            :thread="activePin.thread"
            :read-only="!canComment"
            :mentionable="comments.mentionable"
            :can-delete-reply="canDeleteReply"
            @close="closeCard"
            @resolve="comments.setResolved"
            @reply="comments.reply"
            @draft="comments.setReplyDraft"
            @delete-reply="comments.deleteReply"
          >
            <template v-if="canComment" #menu>
              <CommentActionsMenu :thread="activePin.thread" kind="dropdown" />
            </template>
          </CommentThreadCard>
        </PopoverContent>
      </PopoverPortal>
    </AppPopoverRoot>
  </div>
</template>
