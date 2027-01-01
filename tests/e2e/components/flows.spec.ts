import type { Locator } from '@playwright/test'

import { MINUTE_MS, SECOND_MS } from '@open-pencil/std/timing'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as FlowScenes from '#tests/helpers/canvas/interactions/flow'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { startPreview } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers', { clock: true })
const scenes = pageScene<typeof FlowScenes>(
  () => editor.page,
  '/tests/helpers/canvas/interactions/flow.ts'
)

/** Previews the page at its own size; `stage` is what plays from the first screen. */
/**
 * Waits until the canvas has taken the room of the panels preview hides and the view has caught up
 * with it. Before that a screen is still to move, and the pointer would miss it.
 */
async function previewPlaced() {
  await editor.page.waitForFunction(() => {
    const canvas = document.querySelector('[data-test-id="canvas-element"]')
    const stage = document.querySelector<HTMLElement>('[data-test-id="flow-stage"]')
    const store = window.openPencil?.getStore?.()
    const screen = store?.graph.getNode(stage?.dataset.screen ?? '')
    if (!canvas || !stage || !store || !screen) return false
    const { left, width } = canvas.getBoundingClientRect()
    const placed = left + store.state.panX + screen.x * store.state.zoom
    return width === window.innerWidth && Math.abs(stage.getBoundingClientRect().left - placed) < 1
  })
}

async function play() {
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  await waitForSettledScene(editor.page)
  await startPreview(editor.page)
  await previewPlaced()
  const stage = editor.page.getByTestId('flow-stage').first()
  const layer = (name: string) => stage.locator(`[data-layer="${name}"]`)
  /** Where a layer is on the stage. */
  const at = async (found: Locator) => {
    const [box, around] = await Promise.all([found.boundingBox(), stage.boundingBox()])
    return box && around ? { x: box.x - around.x, y: box.y - around.y } : null
  }
  return { stage, layer, at, overlays: stage.getByTestId('flow-overlay') }
}

test.afterEach(async () => {
  await editor.page.keyboard.press('Escape')
  await editor.page.emulateMedia({ reducedMotion: null })
})

test('a link shows the next screen in the place of the one before, and Back returns', async () => {
  const ids = await scenes.build('visits')
  const { stage, layer } = await play()
  await layer('Push').click()
  await expect(stage).toHaveAttribute('data-screen', ids.details)
  await layer('Back').click()
  await expect(stage).toHaveAttribute('data-screen', ids.home)
  await expect(stage.locator('[data-island]')).toHaveCount(1)
})

test('a push moves both screens, and Smart animate the layers they share', async () => {
  const ids = await scenes.build('visits')
  const { stage, layer, at } = await play()
  const screen = (id: string) => stage.locator(`[data-island="${id}"]`)
  await editor.page.clock.pauseAt(new Date(Date.now() + MINUTE_MS))
  await layer('Push').click()
  await editor.page.clock.runFor(SECOND_MS / 2)
  // The screen that comes crosses the whole width while the one that goes takes a part of it.
  const coming = await at(screen(ids.details))
  const going = await at(screen(ids.home))
  expect(coming?.x).toBeGreaterThan(60)
  expect(coming?.x).toBeLessThan(140)
  expect(going?.x).toBeLessThan(0)
  // What reaches out of the stage is cut off.
  const around = await stage.boundingBox()
  const beside = around && { x: around.x + around.width + 20, y: around.y + 100 }
  expect(
    await stage.evaluate(
      (element, point) => !!point && element.contains(document.elementFromPoint(point.x, point.y)),
      beside
    )
  ).toBe(false)
  await editor.page.clock.runFor(SECOND_MS)
  await expect(screen(ids.home)).toHaveCount(0)
  expect(await at(screen(ids.details))).toEqual({ x: 0, y: 0 })
  await editor.page.clock.resume()
  await layer('Back').click()
  await expect(stage).toHaveAttribute('data-screen', ids.home)
  await expect(screen(ids.details)).toHaveCount(0)

  const ball = await layer('Ball').elementHandle()
  await layer('Animate').click()
  await expect(stage).toHaveAttribute('data-screen', ids.morph)
  expect(await ball?.evaluate((element) => element.isConnected)).toBe(true)
  await expect.poll(() => at(layer('Ball'))).toEqual({ x: 160, y: 100 })
})

test('Smart animate moves a card from where it was scrolled to', async () => {
  const ids = await scenes.build('cards')
  const { stage, layer, at } = await play()
  await stage.hover({ position: { x: 190, y: 20 } })
  await editor.page.mouse.wheel(0, 120)
  await expect.poll(() => at(layer('Card'))).toEqual({ x: 20, y: 80 })
  const card = await layer('Card').elementHandle()
  await layer('Card').click()
  await expect(stage).toHaveAttribute('data-screen', ids.details)
  expect(await card?.evaluate((element) => element.isConnected)).toBe(true)
  // Halfway through, whatever the wall clock says.
  await stage.locator('[data-island]').evaluate((island) => {
    for (const animation of island.shadowRoot?.getAnimations() ?? []) {
      animation.pause()
      animation.currentTime = Number(animation.effect?.getComputedTiming().duration) / 2
    }
  })
  expect(await at(layer('Card'))).toEqual({ x: 10, y: 40 })
  expect(await at(layer('Tab'))).toEqual({ x: 75, y: 150 })
})

test('with reduced motion the next screen is there at once', async () => {
  const ids = await scenes.build('visits')
  await editor.page.emulateMedia({ reducedMotion: 'reduce' })
  const { stage, layer } = await play()
  await layer('Push').click()
  await expect(stage.locator('[data-island]')).toHaveCount(1)
  await expect(stage.locator(`[data-island="${ids.details}"]`)).toBeVisible()
})

test('overlays stack over a screen that waits, and close by click, outside, or Escape', async () => {
  await scenes.build('overlays')
  const { stage, layer, at, overlays } = await play()
  await layer('Open').click()
  await expect(overlays).toHaveCount(1)
  expect(await at(overlays)).toEqual({ x: 50, y: 120 })
  await layer('Warn').click()
  await expect(overlays).toHaveCount(2)
  // The top overlay says nothing of clicks outside it, so they do nothing.
  await stage.click({ position: { x: 190, y: 10 } })
  await expect(overlays).toHaveCount(2)
  await layer('Close').click()
  await expect(overlays).toHaveCount(1)
  await stage.click({ position: { x: 30, y: 30 } })
  await expect(overlays).toHaveCount(0)
  await layer('Open').click()
  await expect(overlays).toHaveCount(1)
  await editor.page.keyboard.press('Escape')
  await expect(overlays).toHaveCount(0)
  await expect(stage).toBeVisible()
})

test('a screen scrolls under what stays, and remembers how far', async () => {
  const { feed } = await scenes.build('scrolling')
  const { stage, layer, at } = await play()
  const scrolled = (by: number) =>
    expect.poll(() => at(layer('Section'))).toEqual({ x: 0, y: 50 - by })
  await stage.hover({ position: { x: 190, y: 20 } })
  await editor.page.mouse.wheel(0, 110)
  await scrolled(110)
  expect(await at(layer('Section/Header'))).toEqual({ x: 20, y: 0 })
  expect(await at(layer('Tabs'))).toEqual({ x: 0, y: 160 })

  // A link may keep the place its screen was left at, as Back does.
  await layer('Section/Keep').click()
  await layer('Return').click()
  await scrolled(110)
  await layer('Section/Keep').click()
  await layer('Back').click()
  await scrolled(110)
  await layer('Section/Keep').click()
  await layer('Home').click()
  await expect(stage).toHaveAttribute('data-screen', feed)
  await scrolled(0)
  // Going back past this visit finds the first one where it was left.
  await layer('Out').click()
  await layer('Back').click()
  await scrolled(110)
  await layer('Tabs').click()
  await scrolled(500)
  // The header left with its section.
  expect((await at(layer('Section/Header')))?.y).toBeLessThan(-100)
})

test('full screen plays the flow from its start, scrolls a long page and fits a wide one', async () => {
  const ids = await scenes.build('pages')
  await play()
  await editor.page.getByRole('button', { name: 'Preview full screen' }).click()
  const view = editor.page.getByTestId('full-screen-preview')
  const stage = view.getByTestId('flow-stage')
  await expect(stage).toHaveAttribute('data-screen', ids.long)
  const next = stage.locator('[data-layer="Next"]')
  await next.scrollIntoViewIfNeeded()
  const before = await next.boundingBox()
  await next.click()
  await expect(stage).toHaveAttribute('data-screen', ids.wide)
  const [window, wide] = await Promise.all([view.boundingBox(), stage.boundingBox()])
  expect(wide?.width).toBeCloseTo(window?.width ?? 0, 0)
  await stage.locator('[data-layer="Back"]').click()
  await expect(stage).toHaveAttribute('data-screen', ids.long)
  await expect.poll(() => next.boundingBox()).toEqual(before)
  await editor.page.keyboard.press('Escape')
  await expect(view).toHaveCount(0)
  await expect(editor.page.getByRole('button', { name: /Leave preview/ })).toBeVisible()
})

test('in full screen a link scrolls a long page, and a menu opens beside what opened it', async () => {
  await scenes.build('long')
  await play()
  await editor.page.getByRole('button', { name: 'Preview full screen' }).click()
  const view = editor.page.getByTestId('full-screen-preview')
  const end = view.locator('[data-layer="End"]')
  await expect(end).not.toBeInViewport()
  await view.locator('[data-layer="Down"]').click()
  await expect.poll(async () => (await end.boundingBox())?.y).toBe(0)
  await end.click()
  await expect.poll(async () => (await view.getByTestId('flow-overlay').boundingBox())?.y).toBe(50)
  await editor.page.keyboard.press('Escape')
  await expect(view.getByTestId('flow-overlay')).toHaveCount(0)
  await editor.page.keyboard.press('Escape')
  await expect(view).toHaveCount(0)
})

test('where the browser refuses full screen, a button leaves the preview', async () => {
  await scenes.build('long')
  await play()
  // On a closer prototype than the browser's own methods, which deleting brings back.
  const names = ['requestFullscreen', 'webkitRequestFullscreen']
  await editor.page.evaluate((refused) => {
    const value = () => Promise.reject(new TypeError('Refused'))
    for (const name of refused)
      Object.defineProperty(HTMLDivElement.prototype, name, { configurable: true, value })
  }, names)
  try {
    await editor.page.getByRole('button', { name: 'Preview full screen' }).click()
    // The editor behind stays out of the keyboard's reach, either way round.
    const view = editor.page.getByTestId('full-screen-preview')
    for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await editor.page.keyboard.press(key)
      await expect
        .poll(() =>
          view.evaluate(
            (element) =>
              document.activeElement === document.body ||
              element.closest('dialog')?.contains(document.activeElement)
          )
        )
        .toBe(true)
    }
    await editor.page.getByRole('button', { name: 'Leave full screen' }).click()
    await expect(editor.page.getByTestId('full-screen-preview')).toHaveCount(0)
  } finally {
    await editor.page.evaluate((refused) => {
      for (const name of refused) Reflect.deleteProperty(HTMLDivElement.prototype, name)
    }, names)
  }
})

test('a screen or overlay that is leaving goes nowhere by itself', async () => {
  const { home } = await scenes.build('splash')
  await editor.page.clock.pauseAt(new Date(Date.now() + 2 * MINUTE_MS))
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  await editor.page.keyboard.press('ControlOrMeta+Alt+Enter')
  await editor.page.clock.runFor(SECOND_MS / 10)
  const stage = editor.page.getByTestId('flow-stage').first()
  await stage.locator('[data-layer="Skip"]').click()
  await editor.page.clock.runFor(2 * SECOND_MS)
  await expect(stage).toHaveAttribute('data-screen', home)

  await stage.locator('[data-layer="Open"]').click()
  await editor.page.clock.runFor(SECOND_MS / 10)
  await stage.locator('[data-layer="Close"]').click()
  await editor.page.clock.runFor(2 * SECOND_MS)
  await expect(stage.getByTestId('flow-overlay')).toHaveCount(0)
  await expect(stage).toHaveAttribute('data-screen', home)
  await editor.page.clock.resume()
})
