import type { Page } from '@playwright/test'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { createSwitch, island, setSwitchBehaviour } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

const header = (page: Page) => page.getByTestId('frame-header')
const action = (page: Page, name: string) => header(page).getByRole('button', { name })

/** A frame holding a working switch, selected, and a frame with nothing to play beside it. */
async function createFrames(page: Page) {
  const { setId, islandId } = await createSwitch(page, { nested: true })
  await setSwitchBehaviour(page, setId)
  const plainId = await page.evaluate((frameId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const plain = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Plain',
      x: 400,
      y: 260,
      width: 200,
      height: 100
    })
    store.select([frameId])
    store.requestRender()
    return plain.id
  }, islandId)
  await editor.canvas.waitForRender()
  return { frameId: islandId, plainId }
}

/** Clicks a frame's name above it, as a person selects one. */
async function clickName(page: Page, id: string) {
  const at = await page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const { x, y } = store.graph.getAbsolutePosition(id)
    const { panX, panY, zoom } = store.state
    return { x: x * zoom + panX + 8, y: y * zoom + panY - 12 }
  }, id)
  await editor.canvas.canvas.click({ position: at })
}
const selection = (page: Page) =>
  page.evaluate(() => [...(window.openPencil?.getStore?.().state.selectedIds ?? [])])

test('a frame plays in place from its header while the rest of the canvas is edited', async () => {
  const { page } = editor
  const { frameId, plainId } = await createFrames(page)
  await action(page, 'Play').click()
  const control = island(page, frameId).getByRole('switch')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')

  // Only the frame that can play offers it, and editing another leaves this one as it is.
  await clickName(page, plainId)
  await expect(action(page, 'More actions')).toBeVisible()
  await expect(action(page, 'Play')).toHaveCount(0)
  await editor.canvas.pressKey('ArrowRight')
  await expect
    .poll(() =>
      page.evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.x, plainId)
    )
    .toBe(401)
  await expect(control).toHaveAttribute('aria-checked', 'true')

  // Using the playing frame selects it; its keys are the control's, and Escape stops it.
  await control.click()
  expect(await selection(page)).toEqual([frameId])
  await control.press('Space')
  await expect(control).toHaveAttribute('aria-checked', 'true')
  await control.press('Escape')
  await expect(island(page, frameId)).toHaveCount(0)
  expect(await selection(page)).toEqual([frameId])
  await expect(action(page, 'Play')).toBeVisible()
})

test('a playing frame follows a drag by its name', async () => {
  const { page } = editor
  const { frameId } = await createFrames(page)
  await action(page, 'Play').click()
  const playing = island(page, frameId)
  const before = await playing.boundingBox()
  if (!before) throw new Error('The frame does not play')
  await page.mouse.move(before.x + 12, before.y - 12)
  await page.mouse.down()
  await page.mouse.move(before.x + 52, before.y + 18, { steps: 4 })
  await expect.poll(async () => (await playing.boundingBox())?.x).toBeGreaterThan(before.x + 30)
  await page.mouse.up()
  await action(page, 'Stop').click()
  await expect(playing).toHaveCount(0)
})

test('the header is customized from its own menu and stays so after a reload', async () => {
  const { page } = editor
  await createFrames(page)
  await header(page).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Customize frame header…' }).click()
  const settings = page.getByTestId('settings-frame-header')
  await settings.getByRole('switch', { name: 'Show Play' }).click()
  await settings.getByRole('switch', { name: 'Show Export as PNG' }).click()
  await page.getByTestId('app-settings-done').click()
  await expect(action(page, 'Export as PNG')).toBeVisible()
  await expect(action(page, 'Play')).toHaveCount(0)

  // A hidden action is still in More.
  await action(page, 'More actions').click()
  await page.getByRole('menuitem', { name: 'Play' }).click()
  await expect(page.getByTestId('play-islands')).toBeVisible()

  await page.reload()
  await editor.canvas.waitForInit()
  await createFrames(page)
  await expect(action(page, 'Export as PNG')).toBeVisible()
  await action(page, 'More actions').click()
  await page.getByRole('menuitem', { name: 'Customize frame header…' }).click()
  await settings.getByRole('button', { name: 'Reset to default' }).click()
  await page.getByTestId('app-settings-done').click()
  await expect(action(page, 'Play')).toBeVisible()
})
