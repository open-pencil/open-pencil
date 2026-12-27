import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { pageScene } from '#tests/helpers/canvas/page-scene'
import {
  enabledLibraryStates,
  enterContainer,
  fillFirstSlot,
  layerExists,
  placeInstance,
  selectedInstance,
  slotComponentNames,
  waitForEditor
} from '#tests/helpers/libraries/browser/driver'
import type * as BrowserScenes from '#tests/helpers/libraries/browser/scene'
import { saveToOriginFile } from '#tests/helpers/libraries/files'

const SCENES = '/tests/helpers/libraries/browser/scene.ts'
const scenes = (page: Page) => pageScene<typeof BrowserScenes>(() => page, SCENES)

test('explore component starts from the instance and inserts what was tried', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  const ids = await scenes(page).build('createButtonSet')
  await placeInstance(page, ids.secondaryId)
  await canvas.waitForRender()

  await page.getByTestId('component-properties-explore').click()
  const browser = page.getByTestId('library-browser')
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Button')
  await expect(browser.getByRole('combobox', { name: 'Type' })).toContainText('Secondary')

  const label = browser.getByTestId('library-browser-properties').getByRole('textbox')
  await label.fill('Shuffle')
  await label.press('Enter')
  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()

  const inserted = await selectedInstance(page)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentId).toBe(ids.secondaryId)
  expect(inserted?.texts).toEqual(['Shuffle'])

  // One undo takes the whole insert back: the instance itself, not only its text.
  expect(inserted?.id).toBeTruthy()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await expect.poll(() => layerExists(page, inserted?.id ?? '')).toBe(false)

  // The View menu opens it too, on this file's components.
  await page.getByRole('menuitem', { name: 'View' }).click()
  await page.getByRole('menuitem', { name: 'Components…' }).click()
  await expect(browser).toBeVisible()
  await expect(browser.getByTestId('library-browser-component')).toHaveCount(1)
  // Opened on no particular component, it shows the first one.
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Button')
  canvas.assertNoErrors()
})

test('explore brings the slot content of an instance along and inserts it', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  const ids = await scenes(page).build('createSlottedCard')
  await fillFirstSlot(page, ids.instanceId, ids.starId)

  await page.getByTestId('component-properties-explore').click()
  const browser = page.getByTestId('library-browser')
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Card')
  await expect(browser.getByTestId('library-browser-properties')).toContainText('Body')
  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()

  const inserted = await selectedInstance(page)
  // A new instance, not the explored one, which was selected before.
  expect(inserted?.id).toBeTruthy()
  expect(inserted?.id).not.toBe(ids.instanceId)
  expect(inserted?.componentId).toBe(ids.cardId)
  expect(await slotComponentNames(page, inserted?.id ?? '')).toEqual(['Star'])
  canvas.assertNoErrors()
})

test('insert keeps slot content out of the container it would nest in', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  const ids = await scenes(page).build('createSlottedCard')
  await fillFirstSlot(page, ids.instanceId, ids.starId)
  // Inside Star, a Card holding a Star would make Star contain itself.
  await enterContainer(page, ids.starId)

  await page.getByTestId('component-properties-explore').click()
  const browser = page.getByTestId('library-browser')
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Card')
  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()

  const inserted = await selectedInstance(page)
  // A new instance, not the explored one, which already sits outside Star.
  expect(inserted?.id).toBeTruthy()
  expect(inserted?.id).not.toBe(ids.instanceId)
  expect(inserted?.componentId).toBe(ids.cardId)
  expect(inserted?.parentId).not.toBe(ids.starId)
  expect(await slotComponentNames(page, inserted?.id ?? '')).toEqual(['Star'])
  canvas.assertNoErrors()
})

test('browse library tries a component of a library this file does not use yet', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await scenes(page).build('createButtonSet')
  // The library lives in its file, which the next tab finds it by.
  await saveToOriginFile(page, 'browser-e2e.fig')

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await publish.getByLabel('Library ID').fill('browser-e2e')
  await publish.getByLabel('Library name').fill('Browser E2E')
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Library ID')).toBeHidden()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+KeyN')
  await waitForEditor(page)

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const row = manager.getByText('Browser E2E').locator('..').locator('..')
  await row.getByTestId('library-browse').click()

  const browser = page.getByTestId('library-browser')
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Button')
  await expect(
    browser.getByTestId('library-browser-source').filter({ hasText: 'Browser E2E' })
  ).toHaveAttribute('aria-current', 'true')
  await browser.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: 'Secondary' }).click()
  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()

  const inserted = await selectedInstance(page)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentName).toBe('Type=Secondary')
  expect(await enabledLibraryStates(page)).toEqual([true])
  canvas.assertNoErrors()
})
