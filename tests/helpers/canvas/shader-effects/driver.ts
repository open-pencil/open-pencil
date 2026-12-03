import type { Page } from '@playwright/test'

/** Drives how the editor draws Shader effect frames, in place of the shaders library. */
export function shaderFramesDriver(page: () => Page) {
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
