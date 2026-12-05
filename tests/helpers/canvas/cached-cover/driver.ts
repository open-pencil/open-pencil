import type { Page } from '@playwright/test'

import type * as Thumbnails from '@/app/recent-files/thumbnails'

import type * as CachedCoverScenes from '#tests/helpers/canvas/cached-cover/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

const THUMBNAILS_URL = '/src/app/recent-files/thumbnails.ts'

/** Shows a page on the canvas and composes the Home card cover from the tiles it drew. */
export function cachedCoverDriver(page: () => Page) {
  const scenes = pageScene<typeof CachedCoverScenes>(
    page,
    '/tests/helpers/canvas/cached-cover/scene.ts'
  )
  return {
    async show() {
      await showView(page(), { zoom: 1, panX: 40, panY: 40 })
      await scenes.build('createCoverPage')
    },

    /** The PNG cover the open document's shown tiles compose, as Recent files caches it. */
    async coverFromTiles(): Promise<Buffer> {
      const bytes = await page().evaluate(async (url) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        const thumbnails: typeof Thumbnails = await import(url)
        const cover = thumbnails.homeCardCoverFromTiles(store)
        if (!cover) throw new Error('The shown tiles gave no cover')
        return [...cover]
      }, THUMBNAILS_URL)
      return Buffer.from(bytes)
    }
  }
}
