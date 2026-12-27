import type { Page } from '@playwright/test'

import type { Effect } from '@open-pencil/scene-graph'

/**
 * Drives a layer's Shader effects: the layer they are on, and how the editor draws their frames, in
 * place of the shaders library.
 */
export function shaderEffectsDriver(page: () => Page) {
  return {
    /** Has every frame the editor draws come out solid `color`, a CSS colour. */
    drawSolidFrames(color: string) {
      return page().evaluate((fill) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        store.setShaderRasterizer({
          render: async (_preset, size) => {
            const canvas = new OffscreenCanvas(size.width, size.height)
            const context = canvas.getContext('2d')
            if (!context) return null
            context.fillStyle = fill
            context.fillRect(0, 0, size.width, size.height)
            return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
          }
        })
      }, color)
    },

    /** Adds a 120 by 80 rectangle with `effects` to the open page, and selects it. */
    selectNewLayer(effects: Effect[]) {
      return page().evaluate((list) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const node = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
          name: 'Card',
          width: 120,
          height: 80,
          effects: list
        })
        store.select([node.id])
      }, effects)
    },

    /** The types of the selected layer's effects, in order. */
    selectedEffectTypes() {
      return page().evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const [id] = store.state.selectedIds
        const node = id ? store.graph.getNode(id) : undefined
        return (node?.effects ?? []).map((effect) => effect.type)
      })
    },

    /** Plays a solid `color` in place of the image `hash` on `nodeIds`, as a shader's frame does. */
    playLive(hash: string, color: string, nodeIds: string[]) {
      return page().evaluate(
        ({ hash, color, nodeIds }) => {
          const store = window.openPencil?.getStore?.()
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 100
          const context = canvas.getContext('2d')
          if (!store || !context) throw new Error('Cannot draw a live frame')
          context.fillStyle = color
          context.fillRect(0, 0, 100, 100)
          for (const renderer of store.canvasRenderers) renderer.setLiveImage(hash, canvas, nodeIds)
          store.requestRepaint()
        },
        { hash, color, nodeIds }
      )
    },

    /** Leaves the live image to `nodeIds`, as when a layer sharing it stops, without a new frame. */
    keepLiveOn(hash: string, nodeIds: string[]) {
      return page().evaluate(
        ({ hash, nodeIds }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          for (const renderer of store.canvasRenderers)
            renderer.setLiveImageUsers(hash, new Set(nodeIds))
          store.requestRepaint()
        },
        { hash, nodeIds }
      )
    },

    /** Waits until the editor has drawn every frame it has to. */
    settle() {
      return page().evaluate(async () => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        await store.settleShaderFrames()
      })
    }
  }
}
