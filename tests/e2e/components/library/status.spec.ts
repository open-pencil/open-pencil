import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import {
  forgetLibraryFiles,
  pickOriginFile,
  saveToOriginFile
} from '#tests/helpers/libraries/files'

/** Publishes a one-component library from a document saved as `file`. */
async function publishLibrary(page: Page, file: string, libraryId: string, name: string) {
  await page.evaluate((componentName) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.graph.createNode('COMPONENT', store.state.currentPageId, {
      name: componentName,
      componentKey: componentName.toLowerCase(),
      width: 80,
      height: 32
    })
  }, `${name} button`)
  await saveToOriginFile(page, file)
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await publish.getByLabel('Library ID').fill(libraryId)
  await publish.getByLabel('Library name').fill(name)
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Library ID')).toBeHidden()
  await page.keyboard.press('Escape')
}

async function newDocument(page: Page) {
  await page.keyboard.press('ControlOrMeta+KeyN')
  await expect.poll(() => page.evaluate(() => !!window.openPencil?.getStore?.())).toBe(true)
}

test('says which library a file can’t find, and finds it again where the person picks it', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await publishLibrary(page, 'status-kit.fig', 'status-kit', 'Status kit')
  await newDocument(page)
  await publishLibrary(page, 'other-kit.fig', 'other-kit', 'Other kit')

  await newDocument(page)
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const row = manager.getByText('Status kit', { exact: true }).locator('..').locator('..')
  await row.getByRole('button', { name: 'Enable library' }).click()
  await expect(row.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await expect(row.getByTestId('library-place')).toHaveText('status-kit.fig')
  await page.keyboard.press('Escape')

  // A browser that lost the files it was given, reading the document's libraries again.
  await forgetLibraryFiles(page)
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await expect(manager).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(manager).toBeHidden()
  const banner = page.getByTestId('library-status-banner')
  await expect(banner).toContainText('Status kit can’t be read')
  await expect(banner.getByTestId('library-status-issue')).toContainText(
    'status-kit.fig isn’t where this file expects it'
  )
  // The copies the file holds still draw meanwhile.
  canvas.assertNoErrors()

  // Another library's file is refused.
  await pickOriginFile(page, 'other-kit.fig')
  await banner.getByTestId('library-status-locate').click()
  await expect(
    page
      .getByRole('region', { name: 'Notifications (F8)' })
      .getByText('That file publishes another library: Other kit')
  ).toBeVisible()
  await expect(banner).toBeVisible()

  await pickOriginFile(page, 'status-kit.fig')
  await banner.getByTestId('library-status-locate').click()
  await expect(banner).toBeHidden()
  expect(
    await page.evaluate(
      () => window.openPencil?.getStore?.().graph.enabledLibraries.get('status-kit')?.location
    )
  ).toEqual({ kind: 'file', path: 'status-kit.fig' })
})
