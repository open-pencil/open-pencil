import { expect, test, openContext } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import type * as CompetingRenderer from '#tests/helpers/canvas/recovery/competing-renderer'
import { specDriver } from '#tests/helpers/canvas/spec-driver'
import { pageModule } from '#tests/helpers/runner/browser/handle'

test('keeps recovery independent from cancelling an unsaved-document close', async ({
  browser,
  baseURL
}) => {
  const context = await openContext(browser, { baseURL })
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
  const context = await openContext(browser, { baseURL })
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

test('a recovered spec draws its blocks at the sizes they had, though its fonts load slowly', async ({
  browser,
  baseURL
}) => {
  const context = await openContext(browser, { baseURL })
  const page = await context.newPage()
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const spec = specDriver(() => page)
  await spec.add(
    '# Checkout\n\nPay the **total** now, *please*.\n\n> Prices from billing.\n\n- [ ] Ship\n- [x] Pay\n\n```ts\nconst x = 1\n```\n',
    0,
    0
  )
  // Text lays out once its fonts load, so the sizes to compare are the ones it settles at: every
  // face ready and the sizes the same twice running.
  let saved: Awaited<ReturnType<typeof spec.blockSizes>> = null
  await expect
    .poll(async () => {
      const previous = saved
      saved = (await spec.fontsReady()) ? await spec.blockSizes() : null
      return saved !== null && JSON.stringify(saved) === JSON.stringify(previous)
    })
    .toBe(true)
  await page.evaluate(() => window.openPencil?.getStore?.().persistRecoveryNow())

  // Keep the on-demand italic face pending while the recovered canvas attaches.
  const requested = Promise.withResolvers<true>()
  const fonts = Promise.withResolvers<true>()
  await context.route(/InterVariable-Italic[^/]*\.ttf(?:\?|$)/, async (route) => {
    requested.resolve(true)
    await fonts.promise
    await route.continue()
  })
  page.once('dialog', (dialog) => dialog.accept())
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1, { timeout: 30_000 })
  const competing = await pageModule<typeof CompetingRenderer>(
    page,
    '/tests/helpers/canvas/recovery/competing-renderer.ts'
  )
  await kept.locator('[data-slot="trigger"]').click()
  await expect(page.getByTestId('canvas-element')).toHaveAttribute('data-ready', '1')
  const detach = await competing.evaluateHandle((module) => module.attachCompetingRenderer())
  try {
    await requested.promise
    expect(await spec.fontsReady()).toBe(false)
    fonts.resolve(true)
    await expect.poll(() => spec.fontsReady(), { timeout: 30_000 }).toBe(true)
    await expect.poll(() => spec.blockSizes()).toEqual(saved)
    await spec.showOrigin()
    await waitForSettledScene(page)
    test.info().snapshotSuffix = ''
    expect(await new CanvasHelper(page).screenshotCanvasRegion(540, 600)).toMatchSnapshot(
      'recovered-spec-after-fonts.png'
    )
  } finally {
    fonts.resolve(true)
    await detach.evaluate((release) => release())
    await detach.dispose()
    await competing.dispose()
    await context.close()
  }
})
