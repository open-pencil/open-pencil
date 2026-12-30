import type { Page } from '@playwright/test'

import { expect } from '#tests/e2e/fixtures'
import { pageScene } from '#tests/helpers/canvas/page-scene'
import type * as FindScene from '#tests/helpers/find/scene'

/** Searches a card of texts through the Find panel, and reads back what it selected and wrote. */
export function findDriver(page: () => Page) {
  const scenes = pageScene<typeof FindScene>(page, '/tests/helpers/find/scene.ts')
  const panel = () => page().getByRole('search')
  const field = () => panel().getByRole('searchbox')
  return {
    panel,
    field,
    results: () => panel().getByRole('listitem').getByRole('button'),

    /** Builds a card of `texts` and returns its id and theirs. */
    seed(texts: string[], cardName = 'Card') {
      return scenes.build('createTextCard', cardName, texts)
    },

    async find(query: string) {
      await page().keyboard.press('ControlOrMeta+f')
      await expect(field()).toBeFocused()
      await field().fill(query)
    },

    /** Chooses an item of the options menu. */
    async choose(role: 'menuitemradio' | 'menuitemcheckbox', name: string) {
      await panel().getByRole('button', { name: 'Find options' }).click()
      await page().getByRole(role, { name }).click()
    },

    /** Closes Find and empties it: a document keeps its search, and these specs share one. */
    reset() {
      return page().evaluate(() => {
        const search = window.openPencil?.getStore?.()?.find
        if (!search) return
        search.close()
        search.replacing.value = false
        Object.assign(search.options, { query: '', replacement: '', kind: 'all' })
      })
    },

    clearSelection() {
      return page().evaluate(() => window.openPencil?.getStore?.().clearSelection())
    },

    selectedIds() {
      return page().evaluate(() => [...(window.openPencil?.getStore?.().state.selectedIds ?? [])])
    },

    textsOf(ids: string[]) {
      return page().evaluate((nodeIds) => {
        const graph = window.openPencil?.getStore?.().graph
        return nodeIds.map((id) => graph?.getNode(id)?.text)
      }, ids)
    }
  }
}
