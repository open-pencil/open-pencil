import { MINUTE_MS, SECOND_MS } from '@open-pencil/std/timing'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as InteractionScenes from '#tests/helpers/canvas/interactions/scene'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { island, startPreview } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers', { clock: true })
const scenes = pageScene<typeof InteractionScenes>(
  () => editor.page,
  '/tests/helpers/canvas/interactions/scene.ts'
)
const [gray, red, green] = ['rgb(204, 204, 204)', 'rgb(255, 0, 0)', 'rgb(0, 204, 0)']

/** Shows the page at `panX`, and waits until the canvas, which the islands follow, has drawn it. */
async function panTo(panX: number) {
  await showView(editor.page, { zoom: 1, panX, panY: 0 })
  await waitForSettledScene(editor.page)
}

const layer = (screenId: string, path: string) =>
  island(editor.page, screenId).locator(`[data-layer="${path}"]`)

/** Probe: the component a layer of the document shows. */
const componentOf = (id: string) =>
  editor.page.evaluate((id) => window.openPencil?.getStore?.()?.graph.getNode(id)?.componentId, id)

test('a component with "Change to" interactions changes under the pointer in preview', async () => {
  const ids = await scenes.build('button')
  await panTo(0)
  await startPreview(editor.page)
  const button = layer(ids.screen, 'Button')
  const fill = (color: string) => expect(button).toHaveCSS('background-color', color)

  await fill(gray)
  await button.hover()
  await fill(red)
  await editor.page.mouse.move(4, 400)
  await fill(gray)
  await button.click()
  await fill(green)
  await editor.page.mouse.move(4, 400)
  await fill(green)
  expect(await componentOf(ids.button)).toBe(ids.off)

  await editor.page.keyboard.press('Escape')
  await startPreview(editor.page)
  await fill(gray)
  await editor.page.keyboard.press('Escape')
})

test('a control only the variant changed to holds works', async () => {
  const { screen } = await scenes.build('switchInOpenPanel')
  await panTo(0)
  await startPreview(editor.page)
  const wifi = island(editor.page, screen).getByRole('switch')
  await expect(layer(screen, 'Panel')).toBeVisible()
  await expect(wifi).toHaveCount(0)
  await layer(screen, 'Panel').click({ position: { x: 5, y: 5 } })
  await expect(wifi).toHaveAttribute('aria-checked', 'false')
  await wifi.click()
  await expect(wifi).toHaveAttribute('aria-checked', 'true')
  await editor.page.keyboard.press('Escape')
})

test('an island is made when the view comes near it, and stays', async () => {
  const { screen } = await scenes.build('button')
  await panTo(-20_000)
  await startPreview(editor.page)
  await editor.canvas.waitForRender()
  await expect(island(editor.page, screen)).toHaveCount(0)
  await panTo(0)
  await expect(layer(screen, 'Button')).toBeVisible()
  await panTo(-20_000)
  await expect(island(editor.page, screen)).toHaveCount(1)
  await editor.page.keyboard.press('Escape')
})

test('a layer drawn outside its screen, alone in view, changes when its time comes', async () => {
  const { screen } = await scenes.build('loaderOutside', 20_000, MINUTE_MS / SECOND_MS)
  await panTo(-20_000)
  await startPreview(editor.page)
  const loader = layer(screen, 'Loader')
  await expect(loader).toHaveCSS('background-color', gray)
  await editor.page.clock.runFor(MINUTE_MS + SECOND_MS)
  await expect(loader).toHaveCSS('background-color', green)
  await editor.page.keyboard.press('Escape')
})

test('a layer only the variant changed to draws, far from its screen, changes in view', async () => {
  const { screen } = await scenes.build('loaderInOpenPanel', 20_000, MINUTE_MS / SECOND_MS)
  await panTo(0)
  await startPreview(editor.page)
  await layer(screen, 'Panel').click()
  const loader = layer(screen, 'Panel/Loader')
  await expect(loader).toHaveCSS('background-color', gray)
  await panTo(-20_000)
  await expect(loader).toBeInViewport()
  await editor.page.clock.runFor(MINUTE_MS + SECOND_MS)
  await expect(loader).toHaveCSS('background-color', green)
  await editor.page.keyboard.press('Escape')
})
