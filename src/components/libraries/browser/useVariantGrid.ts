import { useResizeObserver } from '@vueuse/core'
import { nextTick, onScopeDispose, shallowReactive, shallowRef, watch, type Ref } from 'vue'

import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

import { ensureGraphFonts, loadFont } from '@/app/editor/fonts'

import type { LibraryPlayground } from './useLibraryBrowser'

/** What the page the variants are laid out on is called, in the preview's private graph. */
const GRID_PAGE_NAME = 'Variants'
/** How large a variant may be drawn in its cell, and how far past its own size it is enlarged. */
const CELL_CONTENT = 96
const MAX_GRID_ZOOM = 2
/** The attribute that ties a cell of the grid to the variant drawn under it. */
export const VARIANT_CELL_ATTRIBUTE = 'data-variant-cell'

/**
 * All of a set's variants drawn on one canvas under the grid of cells that labels and chooses
 * them: an instance of each on a page of its own in the preview's private graph, placed under its
 * cell, all at one zoom so their sizes compare, and panned as the grid scrolls.
 */
export function useVariantGrid(
  playground: () => LibraryPlayground,
  variants: () => SceneNode[],
  scroller: Ref<HTMLElement | null>
) {
  const editor = shallowRef<Editor | null>(null)
  const ready = shallowRef(false)
  /** Each variant's instance on the grid page, by the variant's ID. */
  let instances = new Map<string, string>()
  let pageId: string | null = null

  function dispose() {
    const graph = editor.value?.graph
    if (graph && pageId) graph.deleteNode(pageId)
    editor.value?.dispose()
    editor.value = null
    ready.value = false
    instances = new Map()
    pageId = null
  }

  function build() {
    dispose()
    const { preview } = playground()
    const { graph } = preview
    const stage = graph.getNode(preview.pageId)
    const page = graph.addPage(GRID_PAGE_NAME)
    pageId = page.id
    // The variants draw on the backgrounds and in the modes the playground's instance does.
    if (stage) {
      graph.updateNode(page.id, {
        source: structuredClone(stage.source),
        variableModes: { ...stage.variableModes }
      })
    }
    for (const variant of variants()) {
      const instance = graph.createInstance(variant.id, page.id, { x: 0, y: 0 })
      if (instance) instances.set(variant.id, instance.id)
    }
    editor.value = createEditor({
      graph,
      state: shallowReactive(createDefaultEditorState(page.id)),
      loadFont,
      skipInitialGraphSetup: true
    })
  }

  /** One zoom for every variant: the largest fits its cell, enlarged at most `MAX_GRID_ZOOM`. */
  function gridZoom(): number {
    const { graph } = playground().preview
    let largest = 1
    for (const id of instances.values()) {
      const node = graph.getNode(id)
      if (node) largest = Math.max(largest, node.width, node.height)
    }
    return Math.min(MAX_GRID_ZOOM, CELL_CONTENT / largest)
  }

  /** Places each instance in the middle of its cell, and pans to where the grid is scrolled. */
  function place() {
    const current = editor.value
    const element = scroller.value
    if (!current || !element || !ready.value) return
    const { graph } = current
    const zoom = gridZoom()
    const origin = element.getBoundingClientRect()
    for (const cell of element.querySelectorAll<HTMLElement>(`[${VARIANT_CELL_ATTRIBUTE}]`)) {
      const id = instances.get(cell.getAttribute(VARIANT_CELL_ATTRIBUTE) ?? '')
      const node = id ? graph.getNode(id) : undefined
      if (!node) continue
      const box = cell.getBoundingClientRect()
      // Where the cell's middle is in the grid's own content, which the canvas draws at `zoom`.
      const middleX = box.left - origin.left + element.scrollLeft + box.width / 2
      const middleY = box.top - origin.top + element.scrollTop + box.height / 2
      graph.updateNode(node.id, {
        x: middleX / zoom - node.width / 2,
        y: middleY / zoom - node.height / 2
      })
    }
    // Moved layers draw anew; a scroll only pans what is drawn.
    current.requestRender()
    scroll()
  }

  function scroll() {
    const current = editor.value
    const element = scroller.value
    if (!current || !element) return
    current.state.zoom = gridZoom()
    current.state.panX = -element.scrollLeft
    current.state.panY = -element.scrollTop
    current.requestRepaint()
  }

  async function onReady() {
    ready.value = true
    const current = editor.value
    if (!current) return
    await ensureGraphFonts(current.graph, [...instances.values()], current.renderer, {
      hide: false
    })
    await nextTick()
    place()
  }

  // Another component, or another set of variants, lays a grid out again.
  watch(
    () =>
      `${playground().key}:${variants()
        .map((variant) => variant.id)
        .join(',')}`,
    build,
    { immediate: true }
  )
  useResizeObserver(scroller, place)
  onScopeDispose(dispose)

  return { editor, onReady, scroll }
}
