import type { Page } from '@playwright/test'

import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createSlide,
  createSlideGrid,
  createSlideRow,
  defaultLayerAnimation,
  defaultSlideTransition,
  transitionFrames,
  type SlideTransitionStyle
} from '@open-pencil/scene-graph/slides'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { expect, test } from '../fixtures'

const SECONDS = 1
/** When the deck's clock starts, which the tests then hold still. */
const START = new Date('2026-01-01T00:00:00Z')

/**
 * A deck of three slides, each with a title that fades in as it appears and a box that slides in
 * on a click: the first pushes to the second, the second slides it in from below, linearly.
 */
async function presentDeck(page: Page) {
  const graph = new SceneGraph()
  const grid = createSlideGrid(graph, graph.getPages()[0].id)
  const row = createSlideRow(graph, grid.id)
  const styles: SlideTransitionStyle[] = ['PUSH_FROM_RIGHT', 'SLIDE_FROM_BOTTOM', 'NONE']
  const slides = styles.map((style) => {
    const slide = createSlide(graph, row.id)
    const transition = { ...defaultSlideTransition(), style, duration: SECONDS }
    graph.updateNode(slide.id, {
      slide: {
        skipped: false,
        notes: '',
        transition: { ...transition, easing: easingPreset('LINEAR') }
      }
    })
    const title = graph.createNode('RECTANGLE', slide.id, {
      name: 'Title',
      width: 600,
      height: 80,
      animation: { ...defaultLayerAnimation(0), style: 'FADE', trigger: 'AFTER_PREVIOUS' }
    })
    const box = graph.createNode('RECTANGLE', slide.id, {
      name: 'Box',
      y: 300,
      width: 200,
      height: 100,
      animation: defaultLayerAnimation(1)
    })
    return { slide, title, box }
  })
  const { html } = await renderNodesToHTML(graph, [grid.id], { html: 'standalone' })
  await page.setViewportSize({ width: 1280, height: 720 })
  // The deck's timers run when a test says: a transition ends only once the clock passes it.
  // Held still a minute after it starts, well past setup, before the page that sets timers loads.
  await page.clock.install({ time: START })
  await page.clock.pauseAt(new Date(START.getTime() + 60_000))
  await page.setContent(html)
  return slides
}

/** Runs the deck's clock past a transition, which then ends and shows the slide arriving. */
const finishTransition = (page: Page) => page.clock.runFor(SECONDS * 1000 + 50)

/** The slide sections' frames with the transition under way held at `seconds`. */
function framesAt(page: Page, seconds: number) {
  return page.evaluate((ms) => {
    for (const animation of document.getAnimations()) {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null
      if (!target?.hasAttribute('data-deck-role')) continue
      animation.pause()
      animation.currentTime = ms
    }
    const frame = (role: string) => {
      const slide = document.querySelector<HTMLElement>(`[data-deck-role="${role}"]`)
      if (!slide) return null
      const style = getComputedStyle(slide)
      const [x = 0, y = 0] =
        style.translate === 'none' ? [] : style.translate.split(' ').map(Number.parseFloat)
      return {
        x,
        y,
        opacity: Number(style.opacity),
        dim: Number(getComputedStyle(slide, '::after').opacity)
      }
    }
    return { from: frame('from'), to: frame('to') }
  }, seconds * 1000)
}

const layerOpacity = (page: Page, id: string) =>
  page
    .locator(`[data-open-pencil-node-id="${id}"]`)
    .evaluate((layer) => Number(getComputedStyle(layer).opacity))

test('a deck page steps through each build, then moves on through the slide transition', async ({
  page
}) => {
  const [first, second] = await presentDeck(page)
  await expect.poll(() => layerOpacity(page, first.title.id)).toBe(1)
  // The box waits for the first press, which plays it; the next moves on.
  expect(await layerOpacity(page, first.box.id)).toBe(0)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => layerOpacity(page, first.box.id)).toBe(1)
  await page.keyboard.press('ArrowRight')

  // Halfway, the push is where the presenter draws it, and the next slide's build waits.
  const halfway = await framesAt(page, SECONDS / 2)
  const drawn = transitionFrames('PUSH_FROM_RIGHT', 0.5)
  expect(halfway.from?.x).toBeCloseTo(drawn.from.x * 1920, 0)
  expect(halfway.to?.x).toBeCloseTo(drawn.to.x * 1920, 0)
  expect(await layerOpacity(page, second.title.id)).toBe(0)
  await finishTransition(page)
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#2')
  await expect.poll(() => layerOpacity(page, second.title.id)).toBe(1)
})

test('a slide in from below darkens the slide it covers as the presenter does', async ({
  page
}) => {
  await presentDeck(page)
  // On to the second slide, then its box, then the slide in to the third.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await finishTransition(page)
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#2')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const at = await framesAt(page, SECONDS * 0.4)
  const drawn = transitionFrames('SLIDE_FROM_BOTTOM', 0.4)
  expect(at.to?.y).toBeCloseTo(drawn.to.y * 1080, 0)
  expect(at.from?.y).toBeCloseTo(drawn.from.y * 1080, 0)
  expect(at.from?.dim).toBeCloseTo(drawn.from.dim, 2)
})

test('moving on mid-step ends the step where it goes, as the presenter draws it', async ({
  page
}) => {
  const [first] = await presentDeck(page)
  await page.keyboard.press('ArrowRight')
  // The box is on its way in when the deck moves on: it is drawn arrived as the slide leaves.
  await page.keyboard.press('ArrowRight')
  expect(await layerOpacity(page, first.box.id)).toBe(1)
})

test('← cuts back to the slide before, every step of it played', async ({ page }) => {
  const [first] = await presentDeck(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await finishTransition(page)
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#2')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#1')
  expect(await layerOpacity(page, first.box.id)).toBe(1)
})

/** A deck of a wide slide, a hidden one, and a smaller one whose layer's motion waits to be played. */
async function mixedDeck(page: Page, address = '') {
  const graph = new SceneGraph()
  const grid = createSlideGrid(graph, graph.getPages()[0].id)
  const row = createSlideRow(graph, grid.id)
  const wide = createSlide(graph, row.id)
  const hidden = createSlide(graph, row.id)
  graph.updateNode(hidden.id, { visible: false })
  const small = createSlide(graph, row.id)
  graph.updateNode(small.id, {
    width: 960,
    height: 540,
    timeline: { duration: 1, autoplay: false, loop: false, muted: true }
  })
  const still = graph.createNode('RECTANGLE', small.id, {
    name: 'Still',
    width: 100,
    height: 100,
    keyframeTracks: {
      opacity: {
        operation: 'SET',
        keyframes: [
          { time: 0, value: { type: 'FLOAT', value: 0.2 }, easing: easingPreset('LINEAR') },
          { time: 1, value: { type: 'FLOAT', value: 1 }, easing: easingPreset('LINEAR') }
        ]
      }
    }
  })
  const { html } = await renderNodesToHTML(graph, [grid.id], { html: 'standalone' })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.clock.install()
  await page.setContent(
    address
      ? html.replace(
          '<script>',
          `<script>history.replaceState(null, '', '${address}');</script><script>`
        )
      : html
  )
  return { wide, hidden, small, still }
}

test('each slide fits the window at its own size, and a hidden slide is passed by', async ({
  page
}) => {
  const { small, still } = await mixedDeck(page)
  expect(await page.locator('.op-deck-slide').count()).toBe(2)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#2')
  const box = await page.locator(`[data-open-pencil-node-id="${small.id}"]`).boundingBox()
  // The 960 × 540 slide fills the 1280 × 720 window, as the wide one did.
  expect(box?.width).toBeCloseTo(1280, 0)
  expect(box?.height).toBeCloseTo(720, 0)
  // Its layer's timeline waits to be started, as exported, after the slide arrived.
  await page.clock.runFor(400)
  expect(await layerOpacity(page, still.id)).toBeCloseTo(0.2, 2)
})

test('an address that names no slide opens the first', async ({ page }) => {
  await mixedDeck(page, '#1.5')
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#1')
  expect(await page.locator('.op-deck-slide[data-shown]').count()).toBe(1)
})
