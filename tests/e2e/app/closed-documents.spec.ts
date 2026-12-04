import type { Page } from '@playwright/test'

import type * as AppTabs from '@/app/tabs'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { testPath } from '#tests/helpers/paths'
const FIXTURE = 'gold-preview.fig'

async function openFixtureInNewTab(page: Page) {
  await page.evaluate(async (fixture) => {
    const tabsURL = '/src/app/tabs/index.ts'
    const tabs: typeof AppTabs = await window.__openPencilTestImport(tabsURL)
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

function activeTabRenderers(page: Page) {
  return page.evaluate(async () => {
    const tabsURL = '/src/app/tabs/index.ts'
    const tabs: typeof AppTabs = await window.__openPencilTestImport(tabsURL)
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
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => Reflect.set(window, '__closedGraphs', []))

  // The first document replaces the empty startup tab and stays open while others close.
  await openFixtureInNewTab(page)
  await expect.poll(() => activeTabRenderers(page)).toBeGreaterThan(0)
  const remainingRenderers = await activeTabRenderers(page)

  for (let cycle = 0; cycle < 3; cycle++) {
    await openFixtureInNewTab(page)
    await page.evaluate(async () => {
      const tabsURL = '/src/app/tabs/index.ts'
      const tabs: typeof AppTabs = await window.__openPencilTestImport(tabsURL)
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
  await expect.poll(() => activeTabRenderers(page)).toBe(remainingRenderers)
})
