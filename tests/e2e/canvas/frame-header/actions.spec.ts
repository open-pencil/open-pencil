import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { frameHeaderDriver } from '#tests/helpers/canvas/frame-header/driver'
import { createSwitch, island, setSwitchBehaviour } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')
const frames = frameHeaderDriver(
  () => editor.page,
  () => editor.canvas
)
const { action } = frames

/** A frame holding a working switch, selected, and a frame with nothing to play beside it. */
async function createFrames() {
  const plainId = await frames.scene.build('plainFrame', 'Plain', 400, 260)
  const { setId, islandId } = await createSwitch(editor.page, { nested: true })
  await setSwitchBehaviour(editor.page, setId)
  await frames.select(islandId)
  await editor.canvas.waitForRender()
  return { frameId: islandId, plainId }
}

test('a frame plays in place from its header while the rest of the canvas is edited', async () => {
  const { page } = editor
  const { frameId, plainId } = await createFrames()
  await action('Play').click()
  const control = island(page, frameId).getByRole('switch')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')

  // Only the frame that can play offers it, and editing another leaves this one as it is.
  await frames.clickName(plainId)
  await expect(action('More actions')).toBeVisible()
  await expect(action('Play')).toHaveCount(0)
  await editor.canvas.pressKey('ArrowRight')
  await expect.poll(() => frames.frameX(plainId)).toBe(401)
  await expect(control).toHaveAttribute('aria-checked', 'true')

  // Using the playing frame selects it; its keys are the control's, and Escape stops it.
  await control.click()
  expect(await frames.selection()).toEqual([frameId])
  await control.press('Space')
  await expect(control).toHaveAttribute('aria-checked', 'true')
  await control.press('Escape')
  await expect(island(page, frameId)).toHaveCount(0)
  expect(await frames.selection()).toEqual([frameId])
  await expect(action('Play')).toBeVisible()
})

test('a playing frame follows a drag by its name', async () => {
  const { page } = editor
  const { frameId } = await createFrames()
  await action('Play').click()
  const playing = island(page, frameId)
  const before = await playing.boundingBox()
  if (!before) throw new Error('The frame does not play')
  await page.mouse.move(before.x + 12, before.y - 12)
  await page.mouse.down()
  await page.mouse.move(before.x + 52, before.y + 18, { steps: 4 })
  await expect.poll(async () => (await playing.boundingBox())?.x).toBeGreaterThan(before.x + 30)
  await page.mouse.up()
  await action('Stop').click()
  await expect(playing).toHaveCount(0)
})

test('the header is customized from its own menu and stays so after a reload', async () => {
  const { page } = editor
  await createFrames()
  await frames.header().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Customize frame header…' }).click()
  const settings = page.getByTestId('settings-frame-header')
  await settings.getByRole('switch', { name: 'Show Play' }).click()
  await settings.getByRole('switch', { name: 'Show Export as PNG' }).click()
  await page.getByTestId('app-settings-done').click()
  await expect(action('Export as PNG')).toBeVisible()
  await expect(action('Play')).toHaveCount(0)

  // A hidden action is still in More.
  await action('More actions').click()
  await page.getByRole('menuitem', { name: 'Play' }).click()
  await expect(page.getByTestId('play-islands')).toBeVisible()

  await page.reload()
  await editor.canvas.waitForInit()
  await createFrames()
  await expect(action('Export as PNG')).toBeVisible()
  await action('More actions').click()
  await page.getByRole('menuitem', { name: 'Customize frame header…' }).click()
  await settings.getByRole('button', { name: 'Reset to default' }).click()
  await page.getByTestId('app-settings-done').click()
  await expect(action('Play')).toBeVisible()
})

test('a header entry moved from its options keeps the keyboard where it lands', async () => {
  const { page } = editor
  await createFrames()
  await action('More actions').click()
  await page.getByRole('menuitem', { name: 'Customize frame header…' }).click()
  const settings = page.getByTestId('settings-frame-header')
  const options = settings.getByRole('button', { name: 'Name options' })
  await options.click()
  await page.getByRole('menuitem', { name: 'Move down' }).click()
  await expect(options).toBeFocused()
  await settings.getByRole('button', { name: 'Reset to default' }).click()
  await page.getByTestId('app-settings-done').click()
})

test('a frame keeps playing in its pane while another pane is used', async () => {
  const { page } = editor
  const id = await frames.scene.build('animatedFrame', 120, 160)
  await frames.select(id)
  await action('Play').click()
  await editor.canvas.waitForRender()
  const playing = page.getByTestId('canvas-area').first()
  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Split right' }).click()
  await expect(playing).toHaveAttribute('data-active-pane', 'false')
  await expect(page.locator('canvas[data-ready="1"]')).toHaveCount(4)
  // The new pane starts as a copy, playing too; stopping it there leaves the first one's run.
  await frames.select(id)
  await action('Stop').click()
  await expect(action('Play')).toBeVisible()
  const canvas = playing.getByTestId('scene-canvas-element')
  // It keeps changing, not once as the pane settles into its new size.
  for (let change = 0; change < 4; change++) {
    const drawn = await canvas.screenshot()
    await expect.poll(async () => (await canvas.screenshot()).equals(drawn)).toBe(false)
  }
})
