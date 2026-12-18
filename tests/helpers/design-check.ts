import type { Page } from '@playwright/test'

import type { SceneNode } from '@open-pencil/scene-graph'

import type * as ApplyModule from '@/app/settings/preferences/apply'

import { pageModule } from '#tests/helpers/runner/browser/handle'

/**
 * Turns the design-issue markers on or off through the same preference View → Design issues sets.
 * A fresh profile starts with them off, so specs that draw markers or Code tab underlines turn them
 * on first.
 */
export async function setDesignIssuesOnCanvas(page: Page, show: boolean) {
  const applyModule = await pageModule<typeof ApplyModule>(
    page,
    '/src/app/settings/preferences/apply.ts'
  )
  await applyModule.evaluate(async ({ setDesignIssuesOnCanvas }, enabled) => {
    setDesignIssuesOnCanvas(enabled)
  }, show)
}

/** Changes a layer as an edit would, then runs the design check without waiting for its pause. */
export async function editLayerAndCheck(page: Page, nodeId: string, changes: Partial<SceneNode>) {
  await page.evaluate(
    ({ id, update }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      store.updateNode(id, update)
      store.designCheck.checkNow()
    },
    { id: nodeId, update: changes }
  )
}
