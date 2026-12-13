import type { Browser } from '@playwright/test'

import { expect, test, openContext, withHeldClock } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { openAppMenu } from '#tests/helpers/menu'
import {
  recordNotifications,
  setWindowFocus,
  shownNotifications
} from '#tests/helpers/notifications'

/** How long the editor waits after an edit before it saves (`src/app/document/autosave/create.ts`). */
const EDIT_SAVE_DELAY_MS = 3_000

/**
 * A page of the test's own whose clock the test moves, and a file whose writes it counts and,
 * while `failWrites` is set, fails, as a full disk would.
 */
async function openAutosavePage(browser: Browser, baseURL: string | undefined) {
  const context = await openContext(browser, { baseURL, viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.clock.install()
  await recordNotifications(page)
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(() => {
    const root = document.documentElement
    const handle = {
      name: 'Plan.fig',
      createWritable: async () => {
        root.dataset.writes = String(Number(root.dataset.writes ?? 0) + 1)
        if (root.dataset.failWrites) throw new Error('disk full')
        return new WritableStream<Uint8Array>({
          close() {
            root.dataset.modified = String(Number(root.dataset.modified ?? 0) + 1)
          }
        })
      },
      // The editor reads the saved file back to note when it last changed, which a write does.
      getFile: async () =>
        new File([], 'Plan.fig', { lastModified: Number(root.dataset.modified ?? 0) })
    } as FileSystemFileHandle
    window.showSaveFilePicker = async () => {
      root.dataset.pickers = String(Number(root.dataset.pickers ?? 0) + 1)
      return handle
    }
  })
  const dataset = (key: 'writes' | 'pickers') =>
    page.evaluate((key) => Number(document.documentElement.dataset[key] ?? 0), key)
  return {
    page,
    canvas,
    writes: () => dataset('writes'),
    pickers: () => dataset('pickers'),
    hasUnsavedChanges: () =>
      page.evaluate(() => window.openPencil?.getStore?.().hasUnsavedChanges()),
    /** Turns on saving automatically from the File menu, which offers it once there is a file. */
    enableAutosave: async () => {
      const menu = await openAppMenu(page, 'File')
      await menu.getByRole('menuitemcheckbox', { name: 'Auto-save to local file' }).click()
    },
    /** Turns on saving automatically for a document the File menu offers no autosave for. */
    enableAutosaveWithoutFile: () =>
      page.evaluate(() => {
        window.openPencil?.getStore?.().setAutosave(true)
      }),
    /** Moves the page's clock past the editor's wait after an edit. */
    passSaveDelay: () => page.clock.runFor(EDIT_SAVE_DELAY_MS),
    close: async () => {
      await page.close()
      await context.close()
    }
  }
}

test('autosave writes an edit to the open file once the editor stops waiting', async ({
  browser,
  baseURL
}) => {
  const file = await openAutosavePage(browser, baseURL)
  await file.page.keyboard.press('ControlOrMeta+Shift+s')
  await expect.poll(file.writes).toBe(1)
  await file.enableAutosave()

  // Held, the clock cannot pass the wait before the test sees the edit unsaved.
  await withHeldClock(file.page, async () => {
    await file.canvas.pressKey('r')
    await file.canvas.drag(400, 400, 460, 460)
    expect(await file.hasUnsavedChanges()).toBe(true)
    expect(await file.writes()).toBe(1)
    await file.passSaveDelay()
  })

  await expect.poll(file.writes).toBe(2)
  await expect.poll(file.hasUnsavedChanges).toBe(false)
  file.canvas.assertNoErrors()
  await file.close()
})

test('no autosave without a file to write to', async ({ browser, baseURL }) => {
  const file = await openAutosavePage(browser, baseURL)
  await file.enableAutosaveWithoutFile()

  await file.canvas.drawRect(100, 100, 50, 50)
  await expect.poll(file.hasUnsavedChanges).toBe(true)
  await file.passSaveDelay()

  // Nothing asks where to save or writes, and the edit stays unsaved.
  expect(await file.pickers()).toBe(0)
  expect(await file.writes()).toBe(0)
  expect(await file.hasUnsavedChanges()).toBe(true)
  file.canvas.assertNoErrors()
  await file.close()
})

test('a failed autosave stays shown, notifies once while away, and saves on retry', async ({
  browser,
  baseURL
}) => {
  const file = await openAutosavePage(browser, baseURL)
  const { page, canvas } = file

  await page.keyboard.press('ControlOrMeta+Shift+s')
  await expect.poll(file.writes).toBe(1)
  await expect.poll(file.hasUnsavedChanges).toBe(false)

  await file.enableAutosave()
  await page.evaluate(() => {
    document.documentElement.dataset.failWrites = 'yes'
  })
  await setWindowFocus(page, false)
  await canvas.drawRect(400, 400, 60, 60)
  await file.passSaveDelay()
  // The failure names the document and the write's error.
  const failure = page.locator('[data-slot="toast"][data-tone="error"]', { hasText: 'disk full' })
  await expect(failure).toBeVisible()
  await expect(failure).toContainText('Plan')
  await expect
    .poll(() => shownNotifications(page))
    .toEqual([
      {
        title: expect.stringContaining('Plan'),
        body: 'disk full',
        tag: expect.stringMatching(/^save:tab-/)
      }
    ])

  // Failing again keeps one failure on screen and sends no second notification.
  await canvas.drawRect(200, 200, 40, 40)
  await file.passSaveDelay()
  await expect.poll(file.writes).toBe(3)
  await expect(failure).toHaveCount(1)
  expect(await shownNotifications(page)).toHaveLength(1)

  await page.evaluate(() => {
    delete document.documentElement.dataset.failWrites
  })
  await failure.getByRole('button', { name: 'Retry save' }).click()
  await expect.poll(file.hasUnsavedChanges).toBe(false)
  await expect(failure).toHaveCount(0)
  expect(await file.writes()).toBe(4)
  await file.close()
})
