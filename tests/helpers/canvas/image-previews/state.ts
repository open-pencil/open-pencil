import type { Page } from '@playwright/test'

export async function imagePreviewState(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const renderer = store?.canvasRenderers.find((value) => value.tracksSceneSettlement)
    if (!renderer || !store) throw new Error('Scene renderer unavailable')
    return {
      enabled: renderer.viewportImageRendering,
      idle: renderer.images.previews.idle,
      keys: [...renderer.images.cache.entries()].map(([key]) => key),
      weight: renderer.images.cache.weight,
      originals: store.graph.images.size,
      encodedBytes: [...store.graph.images.values()].reduce(
        (sum, bytes) => sum + bytes.byteLength,
        0
      )
    }
  })
}
