import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

test('keeps recovery independent from cancelling an unsaved-document close', async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()

  await page.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = store.createShape('RECTANGLE', 120, 120, 240, 140)
    await store.persistRecoveryNow()
    store.updateNode(id, { name: 'Retained recovery rectangle' })
    await store.persistRecoveryNow()
  })

  await page.keyboard.press('ControlOrMeta+t')
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(2)
  await page.locator('[data-slot="tab-item"]').first().getByTestId('tabbar-close').click()
  await expect(page.getByRole('alertdialog', { name: /Save changes to/ })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(2)
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const request = indexedDB.open('open-pencil-recovery')
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        const transaction = database.transaction('meta')
        const countRequest = transaction.objectStore('meta').count()
        return new Promise<number>((resolve, reject) => {
          countRequest.onsuccess = () => resolve(countRequest.result)
          countRequest.onerror = () => reject(countRequest.error)
        })
      })
    )
    .toBe(1)

  // A reload leaves the copy on purpose, so Home lists it without calling it a crash's.
  page.once('dialog', (dialog) => dialog.accept())
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1)
  await expect(kept).not.toContainText('Kept after a crash')
  await kept.locator('[data-slot="trigger"]').click()
  await expect(page.getByText('Retained recovery rectangle')).toBeVisible()
  await expect(page.getByTestId('home-recovery')).toHaveCount(0)

  await context.close()
})

test('lists the unsaved work of a window that crashed on Home', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL })
  const crashing = await context.newPage()
  await crashing.goto('/?test')
  await new CanvasHelper(crashing).waitForInit()
  await crashing.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = store.createShape('RECTANGLE', 120, 120, 240, 140)
    store.updateNode(id, { name: 'Crashed recovery rectangle' })
    await store.persistRecoveryNow()
  })
  // The renderer goes away without unloading the page, as in a crash.
  const cdp = await context.newCDPSession(crashing)
  const crashed = crashing.waitForEvent('crash')
  // Chromium never answers this command: the page it would answer from is gone.
  void cdp.send('Page.crash').catch(() => undefined)
  await crashed

  const page = await context.newPage()
  await page.goto('/?recent-files')
  const lost = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(lost).toHaveCount(1)
  await expect(lost).toContainText('Kept after a crash')
  // The cover stored with the copy decodes to an image on the card.
  await expect(lost.locator('img')).toHaveAttribute('src', /^blob:/)
  await expect
    .poll(() => lost.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await lost.locator('[data-slot="trigger"]').click()
  await expect(page.getByText('Crashed recovery rectangle')).toBeVisible()

  await context.close()
})

/** How late every font arrives while a recovered spec opens, as on a slow connection. */
const SLOW_FONT_MS = 1_500

test('a recovered spec draws its blocks at the sizes they had, though its fonts load slowly', async ({
  browser,
  baseURL
}) => {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const blockSizes = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const spec = store.graph
        .getChildren(store.state.currentPageId)
        .find((node) => node.type === 'SPEC')
      if (!spec) return null
      return store.graph.getChildren(spec.id).map((layer) => [layer.type, Math.round(layer.height)])
    })
  await page.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    await store.placeSpecMarkdown(
      store.state.currentPageId,
      { x: 0, y: 0 },
      '# Checkout\n\nPay the **total** now, *please*.\n\n> Prices from billing.\n\n- [ ] Ship\n- [x] Pay\n\n```ts\nconst x = 1\n```\n'
    )
    store.clearSelection()
  })
  // Text lays out once its fonts load, so the sizes to compare are the ones it settles at: every
  // face ready and the sizes the same twice running.
  const fontsReady = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      const renderer = store?.renderer
      if (!store || !renderer) return false
      const texts = [...store.graph.getAllNodes()].filter((node) => node.type === 'TEXT')
      return texts.every((node) => renderer.nodeFontReadiness(node) === 'ready')
    })
  let saved: Awaited<ReturnType<typeof blockSizes>> = null
  await expect
    .poll(async () => {
      const previous = saved
      saved = (await fontsReady()) ? await blockSizes() : null
      return saved !== null && JSON.stringify(saved) === JSON.stringify(previous)
    })
    .toBe(true)
  await page.evaluate(() => window.openPencil?.getStore?.().persistRecoveryNow())

  // Every font arrives late, as on a slow connection, while the copy opens again.
  await context.route(/\.(ttf|woff2?|otf)(\?|$)/, async (route) => {
    await new Promise((resolve) => {
      setTimeout(resolve, SLOW_FONT_MS)
    })
    await route.continue()
  })
  page.once('dialog', (dialog) => dialog.accept())
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1, { timeout: 30_000 })
  await kept.locator('[data-slot="trigger"]').click()
  await expect.poll(blockSizes, { timeout: 30_000 }).toEqual(saved)

  await context.close()
})
