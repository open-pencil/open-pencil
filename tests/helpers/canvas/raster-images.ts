import { Buffer } from 'node:buffer'

import type { Page } from '@playwright/test'

import type { Size } from '@open-pencil/scene-graph/primitives'

export function contrastingBlocksPNG(
  page: Page,
  block: Size = { width: 4, height: 6 }
): Promise<number[]> {
  return page.evaluate(async ({ width, height }) => {
    const blocks = ['#e01b24', '#2ec27e', '#1c71d8', '#f6d32d', '#ffffff', '#000000']
    const canvas = new OffscreenCanvas(width * 3, height * 2)
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('2D context unavailable')
    }
    blocks.forEach((color, index) => {
      context.fillStyle = color
      context.fillRect((index % 3) * width, Math.floor(index / 3) * height, width, height)
    })
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return [...new Uint8Array(await blob.arrayBuffer())]
  }, block)
}

export async function exportedPNG(page: Page, nodeIds: string[], scale: number): Promise<Buffer> {
  const bytes = await page.evaluate(
    async ({ ids, exportScale }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) {
        throw new Error('OpenPencil store not initialized')
      }
      const png = await store.renderExportImage(ids, exportScale, 'PNG')
      if (!png) {
        throw new Error('Export failed')
      }
      return [...png]
    },
    { ids: nodeIds, exportScale: scale }
  )
  return Buffer.from(bytes)
}
