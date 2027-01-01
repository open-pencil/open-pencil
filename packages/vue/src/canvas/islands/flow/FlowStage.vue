<script setup lang="ts">
import { matchesKeyboardEvent } from '@tanstack/hotkeys'
import { useEventListener } from '@vueuse/core'
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue'

import {
  currentVisit,
  flowScreen,
  overlayFrame,
  overlayPlace,
  overlaySettings,
  PlayFlow,
  previewSeconds,
  screenFrames,
  startedFlow,
  type FlowFrame,
  type FlowOverlay,
  type FlowState,
  type FlowVisit,
  type FollowedAction,
  type LiveInputs,
  type LiveRun,
  type PreviewMotion
} from '@open-pencil/core'
import { colorToCSS } from '@open-pencil/scene-graph/color'
import { nodeCornerRadii } from '@open-pencil/scene-graph/corners'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import type { Size } from '@open-pencil/scene-graph/primitives'

import Island from '#vue/canvas/islands/Island.vue'
import {
  createIslandSession,
  type IslandSession,
  type ScrollPlaces
} from '#vue/canvas/islands/session'
import { useIslandMotion } from '#vue/canvas/islands/transition'
import { useEditor } from '#vue/editor/context'
import { useActiveWindow } from '#vue/lifecycle/active-window'
import { useOverlayOpen } from '#vue/lifecycle/overlays'

import { flashHotspots } from './hotspots'
import { useFlowMotion } from './motion'

/**
 * A prototype playing from one of its screens: links put the next screen in the place of the one
 * before, and open overlays over it. Each screen is a live island, so its controls work, and what
 * a layer was changed to follows it to the screens that have it too.
 */
const {
  startId,
  run,
  view,
  tokens,
  area,
  clips = false,
  interactive = true,
  active = true,
  viewport = null,
  scroller = null
} = defineProps<{
  /** The screen it starts on. */
  startId: string
  /** The run it plays in: a new revision starts it over. */
  run: LiveRun
  /** The canvas it lies over, whose clock the first screen's timeline follows. */
  view?: LiveInputs
  tokens: CSSStyleSheet
  /** The part of the page near the view, outside which nothing waits; everywhere if unset. */
  area?: () => VisualBounds
  /** Whether what reaches out of a screen is always cut off, as where nothing is around it. */
  clips?: boolean
  /** Whether it takes the pointer, rather than a tool that draws over it. */
  interactive?: boolean
  /** Whether Escape is its to take, among the prototypes playing beside each other. */
  active?: boolean
  /** What shows the screen where it is smaller than it, which overlays are placed in. */
  viewport?: Size | null
  /** What scrolls around a screen larger than the viewport. */
  scroller?: HTMLElement | null
}>()
const emit = defineEmits<{
  /** Another screen is shown. */
  screen: [screenId: string]
  /** Escape, with nothing on the screen to close first. */
  leave: []
}>()

const editor = useEditor()
const stage = useTemplateRef<HTMLElement>('stage')
const moves = useIslandMotion()

const flow = shallowRef(startedFlow(startId))
/** The island that shows the screen; Smart animate keeps it, so its layers move to the next. */
const islandKey = ref(0)
const leavingKey = ref(0)
const session = shallowRef(createIslandSession())
/** The session of the screen that leaves, which a link that starts components over replaces. */
const leavingSession = shallowRef(session.value)
let shownSession = session.value
/** When each visit and overlay was shown, by key, for its timeline to start at. */
const shownAt = new Map<number, number>()
// An overlay may hold a layer named as one of the screen's, and both are on show.
const overlaySessions = new Map<string, IslandSession>()
/** How far each visit and overlay was scrolled, by key, which Back returns to. */
const scrolled = new Map<number, ScrollPlaces>()
/** How far each screen was when it was last shown, which a link that keeps it starts from. */
const lastScrolled = new Map<string, ScrollPlaces>()
let keepsScroll = false

/** Where the whole screen's own place is kept among those of its parts. */
const WHOLE_SCREEN = 'screen:'

function placesOf({ key, screenId }: Pick<FlowVisit, 'key' | 'screenId'>): ScrollPlaces {
  const known = scrolled.get(key)
  const places = known ?? new Map(keepsScroll ? lastScrolled.get(screenId) : undefined)
  if (!known) scrolled.set(key, places)
  return places
}

function write(next: FlowState) {
  const before = currentVisit(flow.value)
  const after = currentVisit(next)
  lastScrolled.set(before.screenId, placesOf(before))
  if (after.key !== before.key) {
    leavingKey.value = islandKey.value
    if (!(moves.value && next.move?.transition.style === 'SMART_ANIMATE')) islandKey.value++
    if (scroller)
      placesOf(before).set(WHOLE_SCREEN, { x: scroller.scrollLeft, y: scroller.scrollTop })
    leavingSession.value = shownSession
    shownSession = session.value
    emit('screen', after.screenId)
  }
  for (const showing of [after, ...next.overlays]) {
    if (!shownAt.has(showing.key)) shownAt.set(showing.key, previewSeconds())
    lastScrolled.set(showing.screenId, placesOf(showing))
  }
  flow.value = next
  if (next.move && !moves.value) play.settle(next.move.key)
}

const play = new PlayFlow({ graph: () => editor.graph, read: () => flow.value, write })

function restart() {
  session.value = createIslandSession()
  shownSession = session.value
  overlaySessions.clear()
  shownAt.clear()
  play.restart(startId)
  // After the run before is left, which keeps where its screen was.
  scrolled.clear()
  lastScrolled.clear()
  islandKey.value++
  emit('screen', startId)
}
watch([() => startId, () => run.revision], restart)

const position = useFlowMotion(
  () => flow.value.move,
  (key) => play.settle(key)
)

watch(
  // The visit itself, as a run that starts over names its first as the one before did.
  () => currentVisit(flow.value),
  () => {
    const place = placesOf(currentVisit(flow.value)).get(WHOLE_SCREEN)
    scroller?.scrollTo({ left: place?.x ?? 0, top: place?.y ?? 0, behavior: 'instant' })
  },
  { flush: 'post' }
)

const sizeOf = (screenId: string): Size => {
  void editor.state.sceneVersion
  const node = editor.graph.getNode(screenId)
  return { width: node?.width ?? 0, height: node?.height ?? 0 }
}
const current = computed(() => currentVisit(flow.value))
const size = computed(() => sizeOf(current.value.screenId))
/** The part of the screen in view, which overlays open over. */
const shown = computed<Size>(() => ({
  width: Math.min(size.value.width, viewport?.width ?? Infinity),
  height: Math.min(size.value.height, viewport?.height ?? Infinity)
}))

const smart = computed(() =>
  flow.value.move?.leaving && islandKey.value === leavingKey.value
    ? flow.value.move.transition
    : null
)

const moved = ({ x, y, opacity }: FlowFrame) => ({
  transform: x !== 0 || y !== 0 ? `translate(${x}px, ${y}px)` : undefined,
  opacity: opacity < 1 ? String(opacity) : undefined
})

/** The screens on show, each with how it is drawn: the one that leaves beside the one that comes. */
const screens = computed(() => {
  const { move } = flow.value
  const visit = current.value
  const leaving = smart.value ? null : move?.leaving
  if (!move || !leaving) return [{ key: islandKey.value, visit, style: {}, dim: 0, leaving: false }]
  const frames = screenFrames(move, position.value, sizeOf(leaving.screenId), size.value)
  const screen = (key: number, shownVisit: FlowVisit, side: 'leaving' | 'current') => ({
    key,
    visit: shownVisit,
    style: { ...moved(frames[side]), zIndex: frames.above === side ? 1 : 0 },
    dim: frames[side].dim,
    leaving: side === 'leaving'
  })
  return [screen(leavingKey.value, leaving, 'leaving'), screen(islandKey.value, visit, 'current')]
})

/** The overlays on show, one that closes among them until it is gone. */
const overlays = computed(() => {
  const { overlays: open, move } = flow.value
  const moving = move?.overlay ?? null
  const closing = moving && move?.reversed ? moving : null
  const top = open.findLast(({ heldBy }) => heldBy === null)
  return [...open, ...(closing ? [closing] : [])].map((overlay) => {
    const settings = overlaySettings(editor.graph.getNode(overlay.screenId))
    const box = sizeOf(overlay.screenId)
    const place = overlayPlace(settings, overlay, box, shown.value)
    const frame =
      move && moving?.key === overlay.key
        ? overlayFrame(move.transition, position.value, place, box, shown.value)
        : null
    return {
      overlay,
      settings,
      style: {
        left: `${place.x}px`,
        top: `${place.y}px`,
        width: `${box.width}px`,
        ...(frame ? moved(frame) : {})
      },
      shade: {
        background: settings.background ? colorToCSS(settings.background) : undefined,
        opacity: frame ? String(Math.min(1, Math.max(0, position.value))) : undefined
      },
      closing: overlay === closing,
      // The one on top has the pointer, and one a hover holds leaves it to the screen.
      inert: overlay === closing || (top !== undefined && open.indexOf(overlay) < open.indexOf(top))
    }
  })
})
/** Whether an overlay keeps the pointer from the screen. */
const covered = computed(() => flow.value.overlays.some(({ heldBy }) => heldBy === null))

const clipped = computed(
  () =>
    clips ||
    flow.value.move !== null ||
    flow.value.overlays.length > 0 ||
    current.value.screenId !== startId
)

/** The screen's own corners, where it is cut off on the canvas with nothing around it. */
const corners = computed(() => {
  void editor.state.sceneVersion
  const screen = editor.graph.getNode(current.value.screenId)
  return (
    screen &&
    nodeCornerRadii(screen)
      .map((radius) => `${radius}px`)
      .join(' ')
  )
})

/** The clock of a screen or overlay a link showed: the run's, from when it was shown. */
function clockOf(key: number): PreviewMotion {
  const { startedAt, pausedAt, started } = run.motion
  const from = shownAt.get(key) ?? startedAt
  return {
    startedAt: Math.max(startedAt, from),
    pausedAt: pausedAt === null ? null : Math.max(pausedAt, from),
    started
  }
}
const isFirst = ({ key }: FlowVisit) => key === 0

function sessionOf({ screenId }: FlowOverlay): IslandSession {
  const known = overlaySessions.get(screenId)
  if (known) return known
  const made = createIslandSession()
  overlaySessions.set(screenId, made)
  return made
}

/** Where an element is in the part of the screen in view, in the design's pixels. */
function placeOf(element: Element) {
  const around = stage.value?.getBoundingClientRect()
  if (!stage.value || !around) return { x: 0, y: 0 }
  const scale = around.width / stage.value.offsetWidth || 1
  const at = element.getBoundingClientRect()
  // Overlays lie over that part, whose corner is the window's once the screen scrolls past it.
  const window = scroller?.getBoundingClientRect() ?? around
  return {
    x: (at.left - Math.max(around.left, window.left)) / scale,
    y: (at.top - Math.max(around.top, window.top)) / scale
  }
}

const OPENED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])

/** Opens a page beside the editor, as a text's link does; never in its place. */
function openPage(address: string) {
  const url = URL.canParse(address) ? new URL(address) : null
  if (url && OPENED_PROTOCOLS.has(url.protocol)) window.open(url.href, '_blank', 'noopener')
}

function follow(
  action: FollowedAction,
  { id, element }: { id: string; element: Element },
  heldBy: string | null
) {
  if (action.type === 'BACK') play.back()
  else if (action.type === 'CLOSE') play.close()
  else if (action.type === 'URL') openPage(action.url)
  else if (action.targetId !== null && flowScreen(editor.graph, action.targetId)) {
    // A link starts its screen from the top unless it says otherwise, as links of files from
    // before Figma let them choose do.
    keepsScroll = !(action.resetScroll ?? !action.preserveScroll)
    if (action.resetComponents && action.navigation === 'NAVIGATE')
      session.value = createIslandSession()
    if (action.resetComponents) overlaySessions.delete(action.targetId)
    play.follow(action, { layerId: id, at: placeOf(element), heldBy })
  }
}

const letGo = (heldBy: string) => play.letGo(heldBy)

const missed = (container: HTMLElement, hotspots: string[]) => {
  if (stage.value) flashHotspots(container, stage.value, hotspots)
}

/** Whether a control on show, such as a select, has an overlay of its own open. */
const controlOpen = () =>
  [...(stage.value?.querySelectorAll('[data-island]') ?? [])].some((island) =>
    island.shadowRoot?.querySelector('[data-island-overlay][data-state="open"]')
  )

/** Whether the overlay that has the pointer closes on a click outside it. */
const closable = computed(
  () =>
    active &&
    overlays.value.findLast(({ overlay, closing }) => overlay.heldBy === null && !closing)?.settings
      .closesOutside === true
)
// Figma's player has no key for it; a page's overlays close with Escape, before the editor's
// Escape leaves preview, and after the overlay of a control in them.
useOverlayOpen(closable)
useEventListener(useActiveWindow(), 'keydown', (event: KeyboardEvent) => {
  if (!matchesKeyboardEvent(event, 'Escape') || !active || controlOpen()) return
  if (closable.value) play.outside()
  else emit('leave')
})
</script>

<template>
  <div
    ref="stage"
    class="relative"
    data-test-id="flow-stage"
    :data-screen="current.screenId"
    :style="{
      width: `${size.width}px`,
      height: `${size.height}px`,
      overflow: clipped ? 'clip' : undefined,
      borderRadius: clipped && !viewport ? corners : undefined
    }"
  >
    <div
      v-for="screen in screens"
      :key="screen.key"
      class="absolute top-0 inset-s-0 w-max"
      :style="screen.style"
      :inert="screen.leaving || covered"
    >
      <Island
        :root-id="screen.visit.screenId"
        :view="view"
        :revision="run.revision"
        :tokens="tokens"
        :area="isFirst(screen.visit) ? area : undefined"
        :clock="isFirst(screen.visit) ? undefined : clockOf(screen.visit.key)"
        :session="screen.leaving ? leavingSession : session"
        :scrolls="placesOf(screen.visit)"
        :leaving="screen.leaving"
        :change="smart"
        :inert="screen.leaving || covered"
        :follow="follow"
        :let-go="letGo"
        @missed="missed"
      />
      <div
        v-if="screen.dim > 0"
        class="absolute inset-0 bg-black"
        :style="{ opacity: screen.dim }"
      />
    </div>
    <!-- Overlays stay in view while a screen larger than the window scrolls under them. -->
    <div
      v-if="overlays.length > 0"
      class="pointer-events-none sticky inset-s-0 top-0 z-2"
      :style="{ width: `${shown.width}px`, height: `${shown.height}px` }"
    >
      <template v-for="item in overlays" :key="item.overlay.key">
        <div
          data-test-id="flow-overlay-shade"
          :class="[
            'absolute inset-0',
            { 'pointer-events-auto': interactive && !item.overlay.heldBy && !item.closing }
          ]"
          :style="item.shade"
          @click="play.outside()"
        />
        <div
          data-test-id="flow-overlay"
          :class="['absolute', { 'pointer-events-auto': interactive }]"
          :style="item.style"
          :inert="item.inert"
        >
          <Island
            :root-id="item.overlay.screenId"
            :revision="run.revision"
            :tokens="tokens"
            :clock="clockOf(item.overlay.key)"
            :session="sessionOf(item.overlay)"
            :scrolls="placesOf(item.overlay)"
            :inert="item.inert"
            :leaving="item.closing"
            :follow="follow"
            :let-go="letGo"
            @missed="missed"
          />
        </div>
      </template>
    </div>
  </div>
</template>
