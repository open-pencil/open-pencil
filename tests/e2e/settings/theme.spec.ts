import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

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
  await expect(appearance.getByRole('radiogroup', { name: 'Light theme' })).toBeVisible()
  await expect(appearance.getByRole('radiogroup', { name: 'Dark theme' })).toBeVisible()
  await mode.getByRole('button', { name: 'Light', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-theme-setting', 'light')
  await expect(appearance.getByRole('radiogroup', { name: 'Dark theme' })).toBeHidden()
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
  const midnight = page
    .getByRole('radiogroup', { name: 'Dark theme' })
    .getByRole('radio', { name: 'Midnight', exact: true })
  await midnight.click()
  await expect(midnight).toBeChecked()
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
  const dark = page.getByRole('radiogroup', { name: 'Dark theme' })
  await dark.getByRole('button', { name: 'New theme' }).click()
  await page.getByRole('menuitem', { name: 'New theme' }).click()
  const editor = page.getByRole('dialog', { name: 'New theme' })
  await editor.getByRole('textbox', { name: 'Name' }).fill('Night shift')
  await editor.getByRole('button', { name: 'Round', exact: true }).click()
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor).toBeHidden()

  const mine = dark.getByRole('radio', { name: 'Night shift', exact: true })
  await expect(mine).toBeChecked()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--radius-md')))
    .toBe('0.75rem')

  await mine.locator('..').getByRole('button', { name: 'Theme actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(mine).toBeHidden()
  await expect(dark.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--radius-md')))
    .toBe('')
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
  const dark = page.getByRole('radiogroup', { name: 'Dark theme' })
  await dark.getByRole('button', { name: 'New theme' }).click()
  await page.getByRole('menuitem', { name: 'New theme' }).click()
  const editor = page.getByRole('dialog', { name: 'New theme' })
  await editor.getByRole('textbox', { name: 'Name' }).fill('Kept nowhere')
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
  await expect(dark.getByRole('radio', { name: 'Dark', exact: true })).toBeChecked()
  await expect(dark.getByRole('radio', { name: 'Kept nowhere' })).toHaveCount(0)
})

test('A theme this device cannot let go stays listed and chosen, and Settings says so', async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.getByTestId('app-settings-trigger').click()
  const dark = page.getByRole('radiogroup', { name: 'Dark theme' })
  await dark.getByRole('button', { name: 'New theme' }).click()
  await page.getByRole('menuitem', { name: 'New theme' }).click()
  const editor = page.getByRole('dialog', { name: 'New theme' })
  await editor.getByRole('textbox', { name: 'Name' }).fill('Stuck')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  const stuck = dark.getByRole('radio', { name: 'Stuck', exact: true })
  await expect(stuck).toBeChecked()

  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'open-pencil:themes:v1') throw new DOMException('Refused', 'QuotaExceededError')
      setItem.call(this, key, value)
    }
  })
  await stuck.locator('..').getByRole('button', { name: 'Theme actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByTestId('settings-theme-failure')).toBeVisible()
  await expect(stuck).toBeChecked()
})
