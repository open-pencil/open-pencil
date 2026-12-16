<script setup lang="ts">
import { useDebounceFn, useDevicePixelRatio, useElementSize } from '@vueuse/core'
import { ContextMenuContent, ContextMenuItem, ContextMenuPortal } from 'reka-ui'
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch, watchEffect } from 'vue'

import { resolveEditorProfile, type EditorState } from '@open-pencil/core'
import { tilesCanHoldPage } from '@open-pencil/core/io/formats/raster'
import { colorToProfileCSS, readableForeground } from '@open-pencil/scene-graph/color'
import { BLACK } from '@open-pencil/scene-graph/constants'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'
import { unionVisualBounds, type VisualBounds } from '@open-pencil/scene-graph/geometry'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import {
  boundsOnMinimap,
  fitMinimap,
  minimapSize,
  minimapToWorld,
  minimapWorld,
  pagePictureSize,
  panToCenter,
  thumbnailSize,
  viewportBounds
} from '@/app/editor/canvas/minimap/geometry'
import { setMinimapShown } from '@/app/settings/preferences/apply'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import { useMenuUI } from '@/components/ui/menu/menu'

import { useMinimapPage } from './useMinimapPage'
import { useMinimapThumbnails } from './useMinimapThumbnails'

const { view, area } = defineProps<{
  /** What the pane shows: its page, pan, zoom, and page colour. */
  view: EditorState
  /** The pane's canvas area, whose size the viewport rectangle follows. */
  area: HTMLElement | null
}>()

/** How long the view stays still before the minimap fits it again. */
const SETTLE_MS = 400

const store = useEditorStore()
const menuText = useMessages('menu')
const menu = useMenuUI({ content: 'min-w-40' })
const { width: areaWidth, height: areaHeight } = useElementSize(() => area)
const { pixelRatio } = useDevicePixelRatio()

/**
 * The page's visible top-level layers, bottom to top, each with its box on the page. Boxes cost
 * a layer each, where what a layer draws would mean walking all of it after every edit; the
 * thumbnails bring their own drawn regions.
 */
const layers = computed(() => {
  void store.state.sceneVersion
  const graph = store.graph
  const page = graph.getNode(view.currentPageId)
  return (page?.childIds ?? []).flatMap((id) => {
    const node = graph.getNode(id)
    if (!node?.visible) return []
    const { x, y, width, height } = getAxisAlignedWorldBounds(node, graph)
    return [{ id, bounds: { minX: x, minY: y, maxX: x + width, maxY: y + height } }]
  })
})

const content = computed(() =>
  layers.value.reduce<VisualBounds | null>(
    (union, layer) => unionVisualBounds(union, layer.bounds),
    null
  )
)

const viewport = computed(() =>
  viewportBounds(view, Math.max(areaWidth.value, 1), Math.max(areaHeight.value, 1))
)

// While the view moves the map only grows, and it fits again once the view is still.
const settled = ref(true)
const settle = useDebounceFn(() => {
  settled.value = true
}, SETTLE_MS)
watch(viewport, () => {
  settled.value = false
  void settle()
})

const dragging = ref(false)
const world = shallowRef<VisualBounds | null>(null)
// The map takes the content's shape, not the view's, so it keeps its shape while the view moves.
const size = shallowRef(minimapSize(null))
watch(
  [content, viewport, settled, dragging],
  () => {
    // A drag keeps the map, its size and scale included, still under the pointer.
    if (dragging.value && world.value) return
    size.value = minimapSize(content.value)
    // Until the canvas is measured there is no view to show, only the content.
    if (areaWidth.value === 0 || areaHeight.value === 0) {
      world.value = content.value
      return
    }
    world.value = minimapWorld(content.value, viewport.value, world.value, settled.value)
  },
  { immediate: true }
)
const transform = computed(() => (world.value ? fitMinimap(world.value, size.value) : null))

// A board's tiles carry its dot grid, and a page too large for the tiles is never whole in them,
// so their layers are drawn one by one; any other page is one picture of the canvas's tiles.
const drawsLayers = computed(
  () =>
    resolveEditorProfile(view).dotGrid !== null ||
    (content.value !== null && !tilesCanHoldPage(content.value))
)
const pagePicture = useMinimapPage(
  store,
  () => view,
  () => (drawsLayers.value ? null : pagePictureSize(size.value, pixelRatio.value))
)

// Thumbnails are sized for the content fitted alone, the largest the map ever shows it, so moving
// the view, which only widens the map, never draws them again.
const requests = computed(() => {
  const bounds = content.value
  if (!bounds || !drawsLayers.value) return []
  const { scale } = fitMinimap(bounds, size.value)
  return layers.value.flatMap(({ id, bounds: drawn }) => {
    const longest = Math.max(drawn.maxX - drawn.minX, drawn.maxY - drawn.minY)
    const size = thumbnailSize(longest, scale, pixelRatio.value)
    return size ? [{ nodeId: id, size }] : []
  })
})
const { tiles, ready: layersReady } = useMinimapThumbnails(store, requests)
const ready = computed(() => (drawsLayers.value ? layersReady.value : pagePicture.value !== null))

/** What the map draws, bottom to top. */
const pictures = computed(() =>
  drawsLayers.value
    ? layers.value.flatMap(({ id }) => tiles.value.get(id) ?? [])
    : [pagePicture.value ?? []].flat()
)

// The map lies on the page, so its edge follows the page's colour rather than the interface's: a
// dark shadow spreads into a grey halo on a light page.
const lightPage = computed(() => readableForeground(view.pageColor) === BLACK)

// The map waits for every thumbnail only to first appear on a page: once it has, a layer added
// later shows its old tile or none until its thumbnail lands, instead of hiding the whole map.
const placed = computed(() => content.value !== null && transform.value !== null)
const appearedOn = ref<string | null>(null)
watchEffect(() => {
  if (ready.value && placed.value) appearedOn.value = view.currentPageId
})
const shown = computed(
  () => placed.value && (ready.value || appearedOn.value === view.currentPageId)
)

const map = useTemplateRef<HTMLCanvasElement>('map')
let frame: number | null = null
function scheduleDraw() {
  if (frame !== null) return
  frame = requestAnimationFrame(() => {
    frame = null
    draw()
  })
}

onBeforeUnmount(() => {
  if (frame !== null) cancelAnimationFrame(frame)
})

function draw() {
  const canvas = map.value
  const placed = transform.value
  if (!canvas || !placed) return
  const ratio = pixelRatio.value
  const { width: cssWidth, height: cssHeight } = size.value
  const width = Math.round(cssWidth * ratio)
  const height = Math.round(cssHeight * ratio)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const space = store.graph.documentColorSpace
  const context = canvas.getContext('2d', { colorSpace: space })
  if (!context) return
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.fillStyle = colorToProfileCSS({ ...view.pageColor, a: 1 }, space, space)
  context.fillRect(0, 0, cssWidth, cssHeight)
  context.imageSmoothingQuality = 'high'
  for (const tile of pictures.value) {
    const { x, y, width: w, height: h } = boundsOnMinimap(placed, tile.thumbnail.bounds)
    context.drawImage(tile.canvas, x, y, w, h)
  }
}

watch([pictures, transform, () => view.pageColor, pixelRatio, shown, map], scheduleDraw, {
  flush: 'post'
})

const viewportStyle = computed(() => {
  const placed = transform.value
  if (!placed) return undefined
  const { x, y, width, height } = boundsOnMinimap(placed, viewport.value)
  return {
    width: `${width}px`,
    height: `${height}px`,
    transform: `translate(${x}px, ${y}px)`
  }
})

// Pressing outside the viewport centres the canvas there; dragging moves it with the pointer.
let grab: { dx: number; dy: number } | null = null

function worldAt(event: PointerEvent | WheelEvent) {
  const placed = transform.value
  const target = event.currentTarget
  if (!placed || !(target instanceof HTMLElement)) return null
  const box = target.getBoundingClientRect()
  return minimapToWorld(placed, event.clientX - box.left, event.clientY - box.top)
}

/** Pans this pane, active once pressed, so its centre lands on the world point `(x, y)`. */
function centerOn(x: number, y: number) {
  const { panX, panY } = panToCenter(store.state, x, y, areaWidth.value, areaHeight.value)
  store.pan(panX - store.state.panX, panY - store.state.panY)
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  const point = worldAt(event)
  if (!point) return
  event.preventDefault()
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  dragging.value = true
  const shownView = viewport.value
  const inside =
    point.x >= shownView.minX &&
    point.x <= shownView.maxX &&
    point.y >= shownView.minY &&
    point.y <= shownView.maxY
  if (inside) {
    grab = {
      dx: point.x - (shownView.minX + shownView.maxX) / 2,
      dy: point.y - (shownView.minY + shownView.maxY) / 2
    }
  } else {
    grab = { dx: 0, dy: 0 }
    centerOn(point.x, point.y)
  }
}

function onPointerMove(event: PointerEvent) {
  if (!grab) return
  const point = worldAt(event)
  if (point) centerOn(point.x - grab.dx, point.y - grab.dy)
}

function endDrag() {
  grab = null
  dragging.value = false
}

function onWheel(event: WheelEvent) {
  const point = worldAt(event)
  if (!point) return
  const { panX, panY, zoom } = store.state
  store.applyZoom(event.deltaY, point.x * zoom + panX, point.y * zoom + panY)
}
</script>

<template>
  <AppContextMenuRoot v-if="shown" :modal="false">
    <AppContextMenuTrigger as-child>
      <!-- Its own right-click menu, in place of the canvas's (`data-canvas-overlay`). -->
      <div
        data-test-id="canvas-minimap"
        data-canvas-obstacle
        data-canvas-overlay="minimap"
        role="img"
        :aria-label="menuText.minimap"
        class="absolute inset-e-3 bottom-3 z-10 cursor-pointer touch-none overflow-hidden rounded-lg bg-panel select-none"
        :class="
          lightPage
            ? 'shadow-[0_0_0_1px_rgb(0_0_0/0.1),0_2px_6px_rgb(0_0_0/0.08)]'
            : 'shadow-(--floating-bar-shadow)'
        "
        :style="{ width: `${size.width}px`, height: `${size.height}px` }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="endDrag"
        @pointercancel="endDrag"
        @lostpointercapture="endDrag"
        @wheel.prevent="onWheel"
        @dblclick="store.zoomToFit()"
        @contextmenu.stop
      >
        <!-- A canvas keeps the color space of its first drawing, so another one takes a new canvas. -->
        <canvas
          ref="map"
          :key="store.state.documentColorSpace"
          class="absolute inset-0 size-full"
          aria-hidden="true"
        />
        <div
          data-test-id="canvas-minimap-viewport"
          class="pointer-events-none absolute inset-s-0 top-0 rounded-sm border-2 border-accent bg-accent/10"
          :style="viewportStyle"
        />
      </div>
    </AppContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent :class="menu.content">
        <ContextMenuItem :class="menu.item" @select="setMinimapShown(false)">
          {{ menuText.hideMinimap }}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenuPortal>
  </AppContextMenuRoot>
</template>
