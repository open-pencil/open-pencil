import { APP_BOOT_TIMEOUT_MS, allowAppBoot, expect, test, openContext } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { loadSceneFonts } from '#tests/helpers/canvas/page-scene'
import { specDriver } from '#tests/helpers/canvas/spec-driver'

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
  // Home starts by listing the copies recovery kept, which takes the app's startup budget.
  allowAppBoot()
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1, { timeout: APP_BOOT_TIMEOUT_MS })
  await expect(kept).not.toContainText('Kept after a crash')
  // Both clicks arrive before the first copy is read.
  await kept.locator('[data-slot="trigger"]').evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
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
  allowAppBoot()
  await page.goto('/?recent-files')
  const lost = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(lost).toHaveCount(1, { timeout: APP_BOOT_TIMEOUT_MS })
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

test('a copy open in one window does not open in another', async ({ browser, baseURL }) => {
  allowAppBoot()
  const context = await openContext(browser, { baseURL })
  const first = await context.newPage()
  await first.goto('/?test')
  await new CanvasHelper(first).waitForInit()
  await first.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = store.createShape('RECTANGLE', 110, 120, 130, 140)
    store.updateNode(id, { name: 'Shared recovery rectangle' })
    await store.persistRecoveryNow()
  })
  first.once('dialog', (dialog) => dialog.accept())
  await first.goto('/?recent-files')
  const second = await context.newPage()
  await second.goto('/?recent-files')
  const card = (page: typeof first) =>
    page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(card(first)).toHaveCount(1, { timeout: APP_BOOT_TIMEOUT_MS })
  await expect(card(second)).toHaveCount(1, { timeout: APP_BOOT_TIMEOUT_MS })

  await card(first).locator('[data-slot="trigger"]').click()
  await expect(first.getByText('Shared recovery rectangle')).toBeVisible()

  // Clicked without focusing the window, which would list the copies again first.
  await card(second)
    .locator('[data-slot="trigger"]')
    .evaluate((button: HTMLButtonElement) => button.click())
  await expect(
    second.getByRole('alert').filter({ hasText: 'Recovery snapshot is no longer available' })
  ).toBeVisible()
  await expect(card(second)).toHaveCount(0)
  await expect(second.getByTestId('recent-files-home')).toBeVisible()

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
  // face loaded, then ready on the canvas, and the sizes the same twice running.
  const textIds = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.graph.getAllNodes()]
      .filter((node) => node.type === 'TEXT')
      .map((node) => node.id)
  })
  await loadSceneFonts(page, textIds)
  let saved: Awaited<ReturnType<typeof spec.blockSizes>> = null
  await expect
    .poll(async () => {
      const previous = saved
      saved = (await spec.fontsReady()) ? await spec.blockSizes() : null
      return saved !== null && JSON.stringify(saved) === JSON.stringify(previous)
    })
    .toBe(true)
  await page.evaluate(() => window.openPencil?.getStore?.().persistRecoveryNow())

  page.once('dialog', (dialog) => dialog.accept())
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1, { timeout: 30_000 })
  // Every font the copy asks for waits until it has opened again, as on a slow connection; Home's
  // own fonts have loaded by now.
  let fontsHeld = true
  const heldFonts: (() => Promise<void>)[] = []
  await context.route(/\.(ttf|woff2?|otf)(\?|$)/, async (route) => {
    if (fontsHeld) heldFonts.push(() => route.continue())
    else await route.continue()
  })
  await kept.locator('[data-slot="trigger"]').click()
  // The copy has opened, and its text is waiting for a face.
  await expect.poll(() => spec.blockSizes()).not.toBeNull()
  await expect.poll(() => heldFonts.length).toBeGreaterThan(0)
  fontsHeld = false
  await Promise.all(heldFonts.splice(0).map((release) => release()))
  await expect.poll(() => spec.blockSizes(), { timeout: 30_000 }).toEqual(saved)

  await context.close()
})
