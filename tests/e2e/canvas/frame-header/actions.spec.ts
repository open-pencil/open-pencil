import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { frameHeaderDriver } from '#tests/helpers/canvas/frame-header/driver'
import { createSwitch, island, setSwitchBehaviour } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')
const frames = frameHeaderDriver(
  () => editor.page,
  () => editor.canvas
)

/** A frame holding a working switch, and a frame with nothing to play beside it. */
async function createFrames() {
  const plainId = await frames.scene.build('plainFrame', 'Plain', 400, 260)
  const { setId, islandId } = await createSwitch(editor.page, { nested: true })
  await setSwitchBehaviour(editor.page, setId)
  await editor.page.evaluate(() => window.openPencil?.getStore?.().clearSelection())
  await editor.canvas.waitForRender()
  return { frameId: islandId, plainId }
}

test('a frame plays in place from its title while the rest of the canvas is edited', async () => {
  const { page } = editor
  const { frameId, plainId } = await createFrames()
  // Play shows on every frame that can play, selected or not, and on no other.
  await expect.poll(() => frames.buttonsOn(frameId)).toEqual(['play'])
  expect(await frames.buttonsOn(plainId)).toEqual([])
  await frames.clickButton(frameId, 'play')
  const control = island(page, frameId).getByRole('switch')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  // Playing selected the frame, so the buttons shown on hover join Stop and Restart.
  await expect.poll(() => frames.buttonsOn(frameId)).toEqual(['chat', 'more', 'stop', 'reset'])

  // Editing another frame leaves this one as it is.
  await frames.clickName(plainId)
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
  await expect.poll(() => frames.buttonsOn(frameId)).toEqual(['chat', 'more', 'play'])
})

test('a section plays its frames on their own timelines, and stays as it is drawn', async () => {
  const { page } = editor
  const { frameId } = await createFrames()
  const sectionId = await frames.scene.build('sectionAround', frameId)
  await editor.canvas.waitForRender()
  await frames.select(sectionId)
  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Play Selected Frame' }).click()
  const playing = island(page, sectionId)
  const opacityOf = (layer: string) =>
    playing
      .locator(`[data-layer="${layer}"]`)
      .evaluate((element) => Number(getComputedStyle(element).opacity))
  expect(await opacityOf('')).toBe(0.5)
  // Half way is as far as the section's own 2 s would take a layer that fades in over 4 s.
  await expect.poll(() => opacityOf('Settings/Fading')).toBeGreaterThan(0.7)

  const control = playing.getByRole('switch')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  // The section starting to move leaves its controls as they were set.
  await page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    store?.graph.updateNode(id, {
      motionPresets: [{ kind: 'rotation', settings: {}, offset: 0 }]
    })
  }, sectionId)
  await editor.canvas.waitForRender()
  await expect(control).toHaveAttribute('aria-checked', 'true')

  await control.press('Escape')
  await expect(playing).toHaveCount(0)
})

test('a playing frame follows a drag by its name', async () => {
  const { page } = editor
  const { frameId } = await createFrames()
  await frames.clickButton(frameId, 'play')
  const playing = island(page, frameId)
  const before = await playing.boundingBox()
  if (!before) throw new Error('The frame does not play')
  await page.mouse.move(before.x + 12, before.y - 12)
  await page.mouse.down()
  await page.mouse.move(before.x + 52, before.y + 18, { steps: 4 })
  await expect.poll(async () => (await playing.boundingBox())?.x).toBeGreaterThan(before.x + 30)
  await page.mouse.up()
  await frames.clickButton(frameId, 'stop')
  await expect(playing).toHaveCount(0)
})

test('the titles are customized from a button’s menu and stay so after a reload', async () => {
  const { page } = editor
  const { frameId, plainId } = await createFrames()
  await frames.clickButton(frameId, 'play', 'right')
  await frames.menu().getByRole('button', { name: 'Customize frame header…' }).click()
  const settings = page.getByTestId('settings-frame-header')
  const showWhen = async (action: string, choice: string) => {
    await settings.getByRole('combobox', { name: `When to show ${action}` }).click()
    await page.getByRole('option', { name: choice, exact: true }).click()
  }
  await showWhen('Play', 'Off')
  await showWhen('Export as PNG', 'Always')
  await showWhen('More actions', 'Always')
  await page.getByTestId('app-settings-done').click()
  await expect(page.getByTestId('app-settings-dialog')).toBeHidden()
  await expect.poll(() => frames.buttonsOn(plainId)).toEqual(['export', 'more'])

  // An action the titles do not show is still in More.
  await frames.clickButton(frameId, 'more')
  await frames.menu().getByRole('button', { name: 'Play' }).click()
  await expect(page.getByTestId('play-islands')).toBeVisible()

  await page.reload()
  await editor.canvas.waitForInit()
  const reloaded = await createFrames()
  await expect.poll(() => frames.buttonsOn(reloaded.plainId)).toEqual(['export', 'more'])
  await frames.clickButton(reloaded.plainId, 'more')
  await frames.menu().getByRole('button', { name: 'Customize frame header…' }).click()
  await settings.getByRole('button', { name: 'Reset to default' }).click()
  await page.getByTestId('app-settings-done').click()
  await expect(page.getByTestId('app-settings-dialog')).toBeHidden()
  // Back to the default: the selected frame keeps Add to chat and More, shown on hover and selection.
  await expect.poll(() => frames.buttonsOn(reloaded.plainId)).toEqual(['chat', 'more'])
})

test('buttons shown on hover join a title while its frame is hovered or selected', async () => {
  const { frameId, plainId } = await createFrames()
  // Add to chat and More show on hover by default; Play is always there, and stays where it is.
  await expect.poll(() => frames.buttonsOn(frameId)).toEqual(['play'])
  await frames.select(frameId)
  await expect.poll(() => frames.buttonsOn(frameId)).toEqual(['chat', 'more', 'play'])
  await frames.clickButton(frameId, 'more')
  await expect(frames.menu().getByRole('button', { name: 'Customize frame header…' })).toBeVisible()
  await editor.page.keyboard.press('Escape')
  // A frame with nothing to play has only those, and only while it is hovered or selected.
  expect(await frames.buttonsOn(plainId)).toEqual([])
  await frames.select(plainId)
  await expect.poll(() => frames.buttonsOn(plainId)).toEqual(['chat', 'more'])
})

test('a header entry moved from its options keeps the keyboard where it lands', async () => {
  const { page } = editor
  const { frameId } = await createFrames()
  await frames.clickButton(frameId, 'play', 'right')
  await frames.menu().getByRole('button', { name: 'Customize frame header…' }).click()
  const settings = page.getByTestId('settings-frame-header')
  const options = settings.getByRole('button', { name: 'Name options' })
  await options.click()
  await page.getByRole('menuitem', { name: 'Move down' }).click()
  await expect(options).toBeFocused()
  await settings.getByRole('button', { name: 'Reset to default' }).click()
  await page.getByTestId('app-settings-done').click()
  await expect(page.getByTestId('app-settings-dialog')).toBeHidden()
})

test('a frame keeps playing in its pane while another pane is used', async () => {
  const { page } = editor
  const id = await frames.scene.build('animatedFrame', 120, 160)
  await frames.clickButton(id, 'play')
  await editor.canvas.waitForRender()
  const playing = page.getByTestId('canvas-area').first()
  await page.getByRole('menuitem', { name: 'View', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Split right' }).click()
  await expect(playing).toHaveAttribute('data-active-pane', 'false')
  await expect(page.locator('canvas[data-ready="1"]')).toHaveCount(4)
  // The new pane starts as a copy, playing too; stopping it there leaves the first one's run.
  await frames.clickButton(id, 'stop')
  await expect.poll(() => frames.buttonsOn(id)).toEqual(['chat', 'more', 'play'])
  const canvas = playing.getByTestId('scene-canvas-element')
  // It keeps changing, not once as the pane settles into its new size.
  for (let change = 0; change < 4; change++) {
    const drawn = await canvas.screenshot()
    await expect.poll(async () => (await canvas.screenshot()).equals(drawn)).toBe(false)
  }
})

test('the View menu plays the selected frame in place and stops it', async () => {
  const { page } = editor
  const { frameId } = await createFrames()
  await frames.select(frameId)
  const playFromMenu = async () => {
    await page.getByRole('menuitem', { name: 'View', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Play Selected Frame' }).click()
  }
  await playFromMenu()
  await expect(island(page, frameId)).toHaveCount(1)
  await playFromMenu()
  await expect(island(page, frameId)).toHaveCount(0)
})
