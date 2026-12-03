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
