import type { Page } from '@playwright/test'

import type * as AppTabs from '@/app/tabs'

import { allowAppBoot, APP_BOOT_TIMEOUT_MS, expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { mockFontsource } from '#tests/helpers/fonts/fontsource'
import { testPath } from '#tests/helpers/paths'
const FIXTURE = 'gold-preview.fig'
import { pageModule } from '#tests/helpers/runner/browser/handle'

async function openFixtureInNewTab(page: Page) {
  const tabsModule = await pageModule<typeof AppTabs>(page, '/src/app/tabs/index.ts')
  await tabsModule.evaluate(async (tabs, fixture) => {
    const response = await fetch(`/__fixtures/${fixture}`)
    await tabs.openFileInNewTab(new File([await response.arrayBuffer()], fixture))
  }, FIXTURE)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        return Boolean(store && store.graph.nodes.size > 100 && !store.state.preparation)
      })
    )
    .toBe(true)
}

async function activeTabRenderers(page: Page) {
  const tabsModule = await pageModule<typeof AppTabs>(page, '/src/app/tabs/index.ts')
  return tabsModule.evaluate(async (tabs) => {
    return tabs.getActiveStore().canvasRenderers.length
  })
}

// A closed tab must release its document. CanvasKit's WebGL context table, an editor's global
// text measurer, store effects created during a component's setup, and app-level event
// subscriptions each kept every closed document alive: store, graph, canvas, and UI tree. A
// closing tab's canvas also registered its renderers with the tab that became active, which
// kept every closed canvas and its whole UI tree alive in the remaining document.
test('documents closed in tabs are released', async ({ page }) => {
  test.setTimeout(90_000)
  await page.route(`**/__fixtures/${FIXTURE}`, (route) =>
    route.fulfill({ path: testPath('fixtures', FIXTURE) })
  )
  // What is released does not depend on the document's fonts: an empty Fontsource catalog lets
  // each copy finish preparing without downloading them.
  await mockFontsource(page, [])
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => Reflect.set(window, '__closedGraphs', []))

  // The first document replaces the empty startup tab and stays open while others close.
  await openFixtureInNewTab(page)
  // A tab starts an editor of its own, canvas and all, within the app's startup budget.
  allowAppBoot()
  await expect
    .poll(() => activeTabRenderers(page), { timeout: APP_BOOT_TIMEOUT_MS })
    .toBeGreaterThan(0)
  const remainingRenderers = await activeTabRenderers(page)

  for (let cycle = 0; cycle < 3; cycle++) {
    await openFixtureInNewTab(page)
    const tabsModule = await pageModule<typeof AppTabs>(page, '/src/app/tabs/index.ts')
    await tabsModule.evaluate(async (tabs) => {
      const store = tabs.getActiveStore()
      const graphs = Reflect.get(window, '__closedGraphs') as WeakRef<object>[]
      graphs.push(new WeakRef(store.graph))
      await tabs.closeTab(tabs.getActiveTabId(), 'discard')
    })
  }

  await expect
    .poll(
      async () => {
        await cdp.send('HeapProfiler.collectGarbage')
        return page.evaluate(
          () =>
            (Reflect.get(window, '__closedGraphs') as WeakRef<object>[]).filter((ref) =>
              ref.deref()
            ).length
        )
      },
      { timeout: 15_000 }
    )
    .toBe(0)
  // The remaining tab's canvas remounts when it becomes active again.
  allowAppBoot()
  await expect
    .poll(() => activeTabRenderers(page), { timeout: APP_BOOT_TIMEOUT_MS })
    .toBe(remainingRenderers)
})
