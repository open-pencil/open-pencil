import type { Page } from '@playwright/test'

import { allowAppBoot, APP_BOOT_TIMEOUT_MS, expect, test, openContext } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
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
  await page.goto('/?recent-files')
  const kept = page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
  await expect(kept).toHaveCount(1)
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
  await expect.poll(() => spec.blockSizes(), { timeout: 30_000 }).toEqual(saved)

  await context.close()
})

async function seedRecoveryCopy(page: Page, rectangle: string) {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.evaluate(async (name) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Editor missing')
    store.renameDocument('Held draft')
    const node = store.createShape('RECTANGLE', 110, 120, 130, 140)
    store.updateNode(node, { name })
    await store.persistRecoveryNow()
  }, rectangle)
}

function recoveryTrigger(page: Page) {
  return page
    .getByTestId('home-recovery')
    .locator('[data-slot="document-entry"] [data-slot="trigger"]')
}

/** Hold the next read of the recovery file without delaying the rest of the editor. */
function holdRecoveryRead(page: Page) {
  return page.evaluateHandle(() => {
    const original = File.prototype.arrayBuffer
    const started = Promise.withResolvers<true>()
    const ready = Promise.withResolvers<true>()
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'Held draft.fig') return original.call(this)
      File.prototype.arrayBuffer = original
      started.resolve(true)
      return ready.promise.then(() => original.call(this))
    }
    return {
      started: started.promise,
      release() {
        File.prototype.arrayBuffer = original
        ready.resolve(true)
      }
    }
  })
}

test('brings the loading recovery tab back from Home on the second click', async ({
  browser,
  baseURL
}) => {
  allowAppBoot()
  const context = await openContext(browser, { baseURL })
  try {
    const page = await context.newPage()
    const rectangle = 'Reactivated recovery rectangle'
    await seedRecoveryCopy(page, rectangle)
    page.once('dialog', (dialog) => dialog.accept())
    await page.goto('/?recent-files')
    const trigger = recoveryTrigger(page)
    await expect(trigger).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })
    const read = await holdRecoveryRead(page)
    try {
      await trigger.click()
      await read.evaluate((control) => control.started)
      const home = page.getByRole('tab', { name: 'Home', exact: true })
      await home.click()
      await expect(home).toHaveAttribute('aria-selected', 'true')
      await trigger.click()
      await expect(page.getByTestId('tabbar-tab').last()).toHaveAttribute('aria-selected', 'true')
    } finally {
      await read.evaluate((control) => control.release())
      await read.dispose()
    }
    await expect(page.getByText(rectangle)).toBeVisible()
  } finally {
    await context.close()
  }
})

for (const timing of ['during', 'after'] as const) {
  test(`a stale recovery card cannot take over a copy ${timing} another browser tab's restore`, async ({
    browser,
    baseURL
  }) => {
    allowAppBoot()
    const context = await openContext(browser, { baseURL })
    try {
      const seed = await context.newPage()
      const rectangle = 'Cross-window recovery rectangle'
      await seedRecoveryCopy(seed, rectangle)
      await seed.close()

      const first = await context.newPage()
      await first.goto('/?recent-files')
      const second = await context.newPage()
      await second.goto('/?recent-files')
      const firstTrigger = recoveryTrigger(first)
      const secondTrigger = recoveryTrigger(second)
      await expect(firstTrigger).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })
      await expect(secondTrigger).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })

      const read = timing === 'during' ? await holdRecoveryRead(first) : null
      try {
        await firstTrigger.click()
        if (read) await read.evaluate((control) => control.started)
        else await expect(first.getByText(rectangle)).toBeVisible()

        // Click the stale card before the second window's focus refresh can remove it.
        await secondTrigger.evaluate((button: HTMLButtonElement) => button.click())
        await expect(
          second.getByRole('alert').filter({ hasText: 'Recovery snapshot is no longer available' })
        ).toBeVisible()
        await expect(second.getByTestId('recent-files-home')).toBeVisible()
      } finally {
        if (read) {
          await read.evaluate((control) => control.release())
          await read.dispose()
        }
      }
      await expect(first.getByText(rectangle)).toBeVisible()
    } finally {
      await context.close()
    }
  })
}
