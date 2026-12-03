import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { deckDriver } from '#tests/helpers/canvas/deck-driver'
import { createSwitch, island, setSwitchBehaviour } from '#tests/helpers/components/behaviours'

const editor = useEditorSetup()
const deck = deckDriver(() => editor.page)

test.afterEach(async () => {
  await deck.stopPresenting()
  await deck.close()
})

/** The slide on show and the steps of its build played. */
async function where() {
  const status = await deck.presentation()
  return status && { index: status.index, played: status.played }
}

test('a deck plays its steps and slides from the keyboard, goes back, and ends on Escape', async () => {
  const [first] = await deck.open([3])
  await deck.addAnimatedBox(first)
  await deck.select([first])
  await editor.page.getByTestId('slides-present').click()
  await editor.page.getByTestId('slides-present-start').click()
  await expect(editor.page.getByTestId('slides-presentation')).toBeVisible()
  expect(await where()).toEqual({ index: 0, played: 0 })
  await editor.page.keyboard.press('ArrowRight')
  await expect.poll(where).toEqual({ index: 0, played: 1 })
  await editor.page.keyboard.press('Space')
  await expect.poll(where).toEqual({ index: 1, played: 0 })
  await editor.page.keyboard.press('ArrowLeft')
  await expect.poll(where).toEqual({ index: 0, played: 1 })
  await editor.page.keyboard.press('Escape')
  await expect(editor.page.getByTestId('slides-presentation')).toBeHidden()
  expect(await where()).toBeNull()
})

test('a control on a slide stays live while the deck is presented', async () => {
  const [first] = await deck.open([1])
  const ids = await createSwitch(editor.page)
  await setSwitchBehaviour(editor.page, ids.setId)
  await deck.placeOnSlide(ids.instanceId, first, 400, 300)
  await deck.present(first)
  const control = island(editor.page, ids.instanceId).getByRole('switch')
  await expect(control).toHaveAttribute('aria-checked', 'false')
  // It shows where the slide has the layer, the slide as large as fits in the middle.
  const area = await editor.page.getByTestId('slide-islands').boundingBox()
  const box = await control.boundingBox()
  if (!area || !box) throw new Error('Expected the islands and the control to be shown')
  const scale = Math.min(area.width / 1920, area.height / 1080)
  expect(box.x).toBeCloseTo(area.x + (area.width - 1920 * scale) / 2 + 400 * scale, 0)
  expect(box.y).toBeCloseTo(area.y + (area.height - 1080 * scale) / 2 + 300 * scale, 0)
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  // The click worked the control; it did not move the deck on.
  expect(await where()).toEqual({ index: 0, played: 0 })
  // Nor do keys pressed on it.
  await control.press('Space')
  await expect(control).toHaveAttribute('aria-checked', 'false')
  expect(await where()).toEqual({ index: 0, played: 0 })
})

test('a control stays live once a layer beside it has animated away', async () => {
  const [first] = await deck.open([2])
  const ids = await createSwitch(editor.page, { nested: true })
  await setSwitchBehaviour(editor.page, ids.setId)
  await deck.placeOnSlide(ids.islandId, first, 400, 300)
  await deck.addExitingBox(ids.islandId)
  await deck.present(first)
  await editor.page.keyboard.press('ArrowRight')
  await expect.poll(where).toEqual({ index: 0, played: 1 })
  const control = island(editor.page, ids.islandId).getByRole('switch')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  expect(await where()).toEqual({ index: 0, played: 1 })
  // The layer that left keeps its place in the live island but is not shown again.
  await expect(island(editor.page, ids.islandId).locator('[data-layer="Leaving"]')).toHaveCSS(
    'visibility',
    'hidden'
  )
})

test("the presenter's window shows the notes and moves the deck", async () => {
  const [first] = await deck.open([2])
  await deck.setNotes(first, 'Open with the numbers')
  await deck.select([first])
  await editor.page.getByTestId('slides-present').click()
  const [presenter] = await Promise.all([
    editor.page.context().waitForEvent('page'),
    editor.page.getByTestId('slides-present-notes').click()
  ])
  await expect(presenter.getByTestId('presenter-counter')).toHaveText('1 of 2')
  await expect(presenter.getByTestId('presenter-notes')).toHaveText('Open with the numbers')
  await presenter.keyboard.press('ArrowRight')
  await expect.poll(where).toEqual({ index: 1, played: 0 })
  await expect(presenter.getByTestId('presenter-counter')).toHaveText('2 of 2')
  await presenter.keyboard.press('Escape')
  await expect(editor.page.getByTestId('slides-presentation')).toBeHidden()
  await expect(presenter.getByText('The presentation has ended')).toBeVisible()
  await presenter.close()
})

test("the presenter's window shows each slide's text", async () => {
  const [first] = await deck.open([2])
  await deck.addText(first, 'Hello')
  await deck.select([first])
  await editor.page.getByTestId('slides-present').click()
  const [presenter] = await Promise.all([
    editor.page.context().waitForEvent('page'),
    editor.page.getByTestId('slides-present-notes').click()
  ])
  const picture = presenter.getByTestId('presenter-current')
  await expect(picture).toBeVisible()
  // The slide is white but for its text: without the text, no pixel of its picture is dark.
  const darkPixels = await picture.evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D context')
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let dark = 0
    for (let at = 0; at < data.length; at += 4) if (data[at] < 64) dark++
    return dark
  })
  expect(darkPixels).toBeGreaterThan(0)
  await presenter.close()
})

test('the Animate tab sets the transition of the slide on the stage', async () => {
  const [first] = await deck.open([2])
  await deck.show(first)
  await editor.page.getByTestId('properties-tab-animate').click()
  await editor.page.getByTestId('animate-add-transition').click()
  await editor.page.locator('[data-property=animate-transition-style]').click()
  await editor.page.getByRole('option', { name: 'Push' }).click()
  await editor.page
    .locator('[data-property=animate-transition-direction]')
    .getByRole('button', { name: 'Up' })
    .click()
  expect(await deck.transitionStyle(first)).toBe('PUSH_FROM_BOTTOM')
  await editor.page.getByTestId('properties-tab-design').click()
})

test('a design has no Present button; only decks present', async () => {
  await expect(editor.page.getByTestId('editor-start-preview')).toBeVisible()
  await expect(editor.page.getByTestId('slides-present')).toHaveCount(0)
})

test("a live control's layers play the slide's timeline at the moment the deck draws", async () => {
  const [first] = await deck.open([1])
  const ids = await createSwitch(editor.page, { nested: true })
  await setSwitchBehaviour(editor.page, ids.setId)
  await deck.placeOnSlide(ids.islandId, first, 400, 300)
  // A glow beside the switch fades out and back over the first second of the slide's 2 s loop.
  await editor.page.evaluate((islandId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const at = (time: number, value: number) => ({
      time,
      value: { type: 'FLOAT' as const, value },
      easing: { easing: 'LINEAR' as const }
    })
    store.graph.createNode('RECTANGLE', islandId, {
      name: 'Glow',
      width: 20,
      height: 20,
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }],
      keyframeTracks: { opacity: { operation: 'SET', keyframes: [at(0, 1), at(0.5, 0), at(1, 1)] } }
    })
  }, ids.islandId)
  await deck.present(first)
  await expect(island(editor.page, ids.islandId).getByRole('switch')).toBeVisible()
  /** The presenter's time on the slide's timeline, and the glow's opacity in the island then. */
  const sample = () =>
    editor.page.evaluate((islandId) => {
      const host = document.querySelector(`[data-island="${islandId}"]`)
      const root = host?.shadowRoot ?? host
      const glow = root?.querySelector<HTMLElement>('[data-layer="Glow"]')
      const time = window.openPencil?.getStore?.().presentationTime() ?? null
      return { time, opacity: glow ? Number(getComputedStyle(glow).opacity) : null }
    }, ids.islandId)
  // Where the track is at a time on the 2 s loop.
  const drawn = (time: number) => {
    const t = time % 2
    if (t >= 1) return 1
    return t < 0.5 ? 1 - t / 0.5 : (t - 0.5) / 0.5
  }
  let lowest = Infinity
  let highest = -Infinity
  for (let i = 0; i < 12; i++) {
    const { time, opacity } = await sample()
    expect(time).not.toBeNull()
    expect(opacity).not.toBeNull()
    // Read within a frame of the timeline's time, which moves the glow two units a second.
    expect.soft(Math.abs((opacity ?? 0) - drawn(time ?? 0))).toBeLessThan(0.08)
    lowest = Math.min(lowest, opacity ?? 0)
    highest = Math.max(highest, opacity ?? 0)
    await editor.page.waitForTimeout(90)
  }
  // It moves: the samples cover its fade.
  expect(highest - lowest).toBeGreaterThan(0.3)
})
