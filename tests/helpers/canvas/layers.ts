import type { Page } from '@playwright/test'

import type { Vector } from '@open-pencil/scene-graph/primitives'

import type * as LayerModeScenes from './layer-modes/scene'
import { pageScene } from './page-scene'

/** A frame to add: its size and layout, and the rectangles inside it. */
interface FrameSetup {
  name: string
  layoutMode?: 'HORIZONTAL' | 'VERTICAL'
  width: number
  height: number
  children: { name: string; x?: number; y?: number; width?: number; height?: number }[]
}

/** Probes and drivers for layers on the current page. */
export function layerDriver(page: () => Page) {
  /** Adds a frame with rectangles inside to the current page; returns their ids. */
  function addFrame(setup: FrameSetup): Promise<{ frame: string; children: string[] }> {
    return page().evaluate(({ children, ...frameProps }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const frame = store.graph.createNode('FRAME', store.state.currentPageId, frameProps)
      const ids = children.map((child) => store.graph.createNode('RECTANGLE', frame.id, child).id)
      store.requestRender()
      return { frame: frame.id, children: ids }
    }, setup)
  }

  /** Selects layers by id, as a click on the canvas does, revealing them in the panel. */
  function select(ids: readonly string[]): Promise<void> {
    return page().evaluate((layerIds) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      store.select([...layerIds])
    }, ids)
  }

  /** The named layer on the current page, with the view it shows in. */
  function layerOnPage(name: string) {
    return page().evaluate((layerName) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const layer = store.graph
        .getChildren(store.state.currentPageId)
        .find((node) => node.name === layerName)
      if (!layer) throw new Error(`No layer named ${layerName}`)
      const { zoom, panX, panY } = store.state
      const { x, y, width, height } = layer
      return { x, y, width, height, view: { zoom, panX, panY } }
    }, name)
  }

  const modeScenes = pageScene<typeof LayerModeScenes>(
    page,
    '/tests/helpers/canvas/layer-modes/scene.ts'
  )

  return {
    /** Probe: the names of the current page's top-level layers, in order. */
    names(): Promise<string[]> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return store.graph.getChildren(store.state.currentPageId).map((node) => node.name)
      })
    },

    /** Probe: the types of the current page's top-level layers, in order. */
    types(): Promise<string[]> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return store.graph.getChildren(store.state.currentPageId).map((node) => node.type)
      })
    },

    /** Setup: a layer named `name` with modes in four collections, and one with a single mode. */
    layersWithModes(name: string) {
      return modeScenes.build('createLayersWithModes', name)
    },

    /** Setup: a layer with one mode ten frames deep, selected so the layers panel shows it. */
    async deepLayerWithMode(): Promise<string> {
      const id = await modeScenes.build('createDeepLayerWithMode')
      await select([id])
      return id
    },

    /** Driver: renames a variable collection, as the variables panel does. */
    renameCollection(id: string, name: string): Promise<void> {
      return page().evaluate(
        ({ collectionId, collectionName }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) {
            throw new Error('OpenPencil store not initialized')
          }
          store.renameCollection(collectionId, collectionName)
        },
        { collectionId: id, collectionName: name }
      )
    },

    /** Probe: where the named layer on the current page lies, in canvas coordinates. */
    async position(name: string): Promise<Vector> {
      const { x, y } = await layerOnPage(name)
      return { x, y }
    },

    /** Where the centre of the named layer shows on the canvas, in canvas-element pixels. */
    async screenCenter(name: string): Promise<Vector> {
      const { x, y, width, height, view } = await layerOnPage(name)
      return {
        x: (x + width / 2) * view.zoom + view.panX,
        y: (y + height / 2) * view.zoom + view.panY
      }
    },

    /**
     * Where the bottom-right handle of the one selected, upright layer shows on the canvas, in
     * canvas-element pixels.
     */
    selectedCorner(): Promise<Vector> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const [id] = store.state.selectedIds
        const layer = id ? store.graph.getNode(id) : undefined
        if (!layer) throw new Error('No layer selected')
        const position = store.graph.getAbsolutePosition(id)
        const { zoom, panX, panY } = store.state
        return {
          x: (position.x + layer.width) * zoom + panX,
          y: (position.y + layer.height) * zoom + panY
        }
      })
    },

    /**
     * Driver: an auto layout frame on the current page with a rectangle per name in its flow,
     * expanded in the layers panel by selecting its first item.
     */
    async autoLayoutWithItems(
      name: string,
      layoutMode: 'HORIZONTAL' | 'VERTICAL',
      itemNames: readonly string[]
    ): Promise<{ frame: string; items: string[] }> {
      const { frame, children: items } = await addFrame({
        name,
        layoutMode,
        width: 400,
        height: 120,
        children: itemNames.map((itemName) => ({ name: itemName, width: 80, height: 80 }))
      })
      await page().evaluate((first) => window.openPencil?.getStore?.().select([first]), items[0])
      return { frame, items }
    },

    /** Driver: a frame on the current page with `count` rectangles named `Child 1` and on. */
    frameWithChildren(name: string, count: number): Promise<{ frame: string; children: string[] }> {
      return addFrame({
        name,
        width: 400,
        height: 400,
        children: Array.from({ length: count }, (_, i) => ({ name: `Child ${i + 1}`, x: i, y: i }))
      })
    },

    /** Driver: selects layers by id, as a click on the canvas does, revealing them in the panel. */
    select,

    /** Driver: clears the selection, so a screenshot shows no handles. */
    clearSelection(): Promise<void> {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.clearSelection()
      })
    }
  }
}
