import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

/** Opens the editor on a new theme, from Settings › Your themes, and names it. */
async function newTheme(page: Page, name: string): Promise<void> {
  await page.getByTestId('settings-theme-new').click()
  await page.getByRole('menuitem', { name: 'New theme', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'New theme' })
    .getByRole('textbox', { name: 'Name' })
    .fill(name)
}

test('Appearance groups theme and animation controls and uses the persisted app theme', async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  const appearance = page.getByRole('region', { name: 'Appearance', exact: true })
  await expect(appearance.getByRole('combobox', { name: 'Animations', exact: true })).toBeVisible()
  const mode = appearance.getByRole('group', { name: 'Theme', exact: true })
  // Following the system, a theme is picked for each appearance.
  await expect(appearance.getByRole('combobox', { name: 'Light theme' })).toBeVisible()
  await expect(appearance.getByRole('combobox', { name: 'Dark theme' })).toBeVisible()
  await mode.getByRole('button', { name: 'Light', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-theme-setting', 'light')
  await expect(appearance.getByRole('combobox', { name: 'Dark theme' })).toBeHidden()
  await page.reload()
  await canvas.waitForInit()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByTestId('app-settings-trigger').click()
  await expect(mode.getByRole('button', { name: 'Light', exact: true })).toHaveAttribute(
    'data-state',
    'on'
  )
  await mode.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await mode.getByRole('button', { name: 'Auto', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme-setting', 'auto')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('A bundled theme recolors the interface, persists, and starts the splash on its canvas', async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const token = (name: string) =>
    page.evaluate(
      (property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(),
      name
    )
  /** The splash's own background as drawn, which the page then hides. */
  const splash = () =>
    page.evaluate(() => {
      const element = document.getElementById('boot-splash')
      return element ? getComputedStyle(element).backgroundColor : null
    })
  /** A token's color as the splash's computed background would read it. */
  const asDrawn = (color: string) =>
    page.evaluate((value) => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = value
      document.body.append(probe)
      const drawn = getComputedStyle(probe).backgroundColor
      probe.remove()
      return drawn
    }, color)
  const builtInPanel = await token('--color-panel')
  expect(await splash()).toBe(await asDrawn(await token('--color-canvas')))

  await page.getByTestId('app-settings-trigger').click()
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await dark.click()
  await page.getByRole('option', { name: 'Midnight', exact: true }).click()
  await expect(dark).toHaveText('Midnight')
  await expect.poll(() => token('--color-panel')).not.toBe(builtInPanel)
  const themed = { panel: await token('--color-panel'), canvas: await token('--color-canvas') }

  await page.reload()
  await canvas.waitForInit()
  await expect.poll(() => token('--color-panel')).toBe(themed.panel)
  // The splash, drawn before the app loaded, started on the chosen theme's canvas.
  expect(await splash()).toBe(await asDrawn(themed.canvas))
})

test("A theme of one's own is made in the editor, used at once, and deleted back to the built-in one", async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  await newTheme(page, 'Night shift')
  const editor = page.getByRole('dialog', { name: 'New theme' })
  await editor.getByRole('button', { name: 'Round', exact: true }).click()
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toBeHidden()

  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await expect(dark).toHaveText('Night shift')
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--radius-md')))
    .toBe('0.75rem')

  const library = page.getByTestId('settings-theme-library')
  await library.getByRole('button', { name: /Night shift/ }).click()
  await page
    .getByRole('dialog', { name: 'Edit theme' })
    .getByRole('button', { name: 'Delete' })
    .click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(library.getByRole('button', { name: /Night shift/ })).toHaveCount(0)
  await expect(dark).toHaveText('Dark')
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--radius-md')))
    .toBe('')
})

test('A theme restyles the controls of the app with classes only it names', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  await newTheme(page, 'Spaced')
  const editor = page.getByRole('dialog', { name: 'New theme' })
  await editor.getByRole('tab', { name: 'Components' }).click()
  await editor.getByRole('option', { name: /^button/ }).click()
  await editor.getByRole('textbox', { name: 'base', exact: true }).fill('tracking-[0.125rem]')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toBeHidden()

  // The button that started the theme is the app's own, outside any preview.
  const button = page.getByTestId('settings-theme-new')
  await expect
    .poll(() => button.evaluate((element) => getComputedStyle(element).letterSpacing))
    .toBe('2px')
})

test('A theme file imported from disk is listed, used, and restyles the controls of the app', async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  const file = {
    type: 'open-pencil-theme',
    version: 1,
    theme: {
      name: 'Imported',
      appearance: 'dark',
      colors: { accent: '#0d9488' },
      components: { button: { defaultVariants: { shape: 'pill' } } }
    }
  }
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('settings-theme-new').click()
  await page.getByRole('menuitem', { name: 'Import from file…' }).click()
  await (
    await chooser
  ).setFiles({
    name: 'imported.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file))
  })

  await expect(page.getByRole('combobox', { name: 'Dark theme' })).toHaveText('Imported')
  await expect(
    page.getByTestId('settings-theme-library').getByRole('button', { name: /Imported/ })
  ).toBeVisible()
  const button = page.getByTestId('settings-theme-new')
  await expect
    .poll(() =>
      button.evaluate((element) => Number.parseFloat(getComputedStyle(element).borderRadius))
    )
    .toBeGreaterThan(100)
})

test('Accent color recolors the interface, persists, and a cancelled custom pick restores it', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const accent = () =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--color-accent'))
  const initial = await accent()

  await page.getByTestId('app-settings-trigger').click()
  const presets = page.getByRole('radiogroup', { name: 'Accent color', exact: true })
  const green = presets.getByRole('radio', { name: 'Green', exact: true })
  await green.click()
  await expect(green).toBeChecked()
  await expect.poll(accent).not.toBe(initial)
  const chosen = await accent()

  await page.reload()
  await canvas.waitForInit()
  await expect.poll(accent).toBe(chosen)

  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-accent-custom').click()
  await page.getByRole('spinbutton', { name: 'Red', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('0')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('settings-accent-custom')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(accent).not.toBe(chosen)
  await page.keyboard.press('Escape')
  await expect.poll(accent).toBe(chosen)
  await expect(green).toBeChecked()
})

test('Escape during a custom accent drag puts back only that drag; closing then restores the accent', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const accent = () =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--color-accent'))
  const initial = await accent()

  await page.getByTestId('app-settings-trigger').click()
  await page.getByTestId('settings-accent-custom').click()
  const area = page.locator('[data-picker-content] .cursor-crosshair')
  const box = await area.boundingBox()
  if (!box) throw new Error('Missing colour area')
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const

  // The first drag ends, so its colour is kept.
  await page.mouse.move(...at(0.9, 0.1))
  await page.mouse.down()
  await page.mouse.move(...at(0.8, 0.2), { steps: 4 })
  await page.mouse.up()
  await expect.poll(accent).not.toBe(initial)
  const first = await accent()

  // Escape during the second drag puts back only that drag.
  await page.mouse.move(...at(0.2, 0.6))
  await page.mouse.down()
  await page.mouse.move(...at(0.3, 0.7), { steps: 4 })
  await expect.poll(accent).not.toBe(first)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(accent).toBe(first)
  await expect(area).toBeVisible()

  // Escape that closes the picker restores the accent it opened with.
  await page.keyboard.press('Escape')
  await expect(area).toHaveCount(0)
  await expect.poll(accent).toBe(initial)
})

test('Escape during the first custom accent drag keeps the preset chosen', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const accent = () =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--color-accent'))

  await page.getByTestId('app-settings-trigger').click()
  const presets = page.getByRole('radiogroup', { name: 'Accent color', exact: true })
  const green = presets.getByRole('radio', { name: 'Green', exact: true })
  await green.click()
  await expect(green).toBeChecked()
  const chosen = await accent()

  await page.getByTestId('settings-accent-custom').click()
  const area = page.locator('[data-picker-content] .cursor-crosshair')
  const box = await area.boundingBox()
  if (!box) throw new Error('Missing colour area')
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7, { steps: 4 })
  await expect.poll(accent).not.toBe(chosen)
  await page.keyboard.press('Escape')
  await page.mouse.up()

  await expect.poll(accent).toBe(chosen)
  await expect(green).toBeChecked()
  await expect(page.getByTestId('settings-accent-custom')).toHaveAttribute('aria-pressed', 'false')
})

test('A theme this device cannot keep leaves the editor open and the selection as it was', async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  // Storage refuses the theme list, as a full one does.
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'open-pencil:themes:v1') throw new DOMException('Full', 'QuotaExceededError')
      setItem.call(this, key, value)
    }
  })
  await page.getByTestId('app-settings-trigger').click()
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await newTheme(page, 'Kept nowhere')
  const editor = page.getByRole('dialog', { name: 'New theme' })
  await editor.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(editor).toBeVisible()
  await expect(editor.getByRole('alert')).toBeVisible()
  // The draft can be kept in a file while the person frees room.
  await expect(
    editor.getByRole('alert').getByRole('button', { name: 'Export to file' })
  ).toBeVisible()
  // With the editor closed, the themes are as they were.
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(editor).toBeHidden()
  await expect(dark).toHaveText('Dark')
  await expect(
    page.getByTestId('settings-theme-library').getByRole('button', { name: /Kept nowhere/ })
  ).toHaveCount(0)
})

test('A theme this device cannot let go stays listed and chosen, and Settings says so', async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await newTheme(page, 'Stuck')
  await page
    .getByRole('dialog', { name: 'New theme' })
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await expect(dark).toHaveText('Stuck')
  const stuck = page.getByTestId('settings-theme-library').getByRole('button', { name: /Stuck/ })

  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'open-pencil:themes:v1') throw new DOMException('Refused', 'QuotaExceededError')
      setItem.call(this, key, value)
    }
  })
  await stuck.click()
  await page
    .getByRole('dialog', { name: 'Edit theme' })
    .getByRole('button', { name: 'Delete' })
    .click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByTestId('settings-theme-failure')).toBeVisible()
  await expect(stuck).toBeVisible()
  await expect(dark).toHaveText('Stuck')
})
