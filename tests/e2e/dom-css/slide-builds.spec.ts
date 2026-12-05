import type { Page } from '@playwright/test'

import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createSlide,
  createSlideGrid,
  createSlideRow,
  defaultLayerAnimation,
  layerFrameAt
} from '@open-pencil/scene-graph/slides'

import { expect, test } from '../fixtures'

/** A slide whose title fades in as it appears, and a box that slides in from the left on a click. */
function deck() {
  const graph = new SceneGraph()
  const slide = createSlide(
    graph,
    createSlideRow(graph, createSlideGrid(graph, graph.getPages()[0].id).id).id
  )
  const fill = [
    { type: 'SOLID' as const, color: { r: 0.2, g: 0.3, b: 0.9, a: 1 }, opacity: 1, visible: true }
  ]
  const title = graph.createNode('RECTANGLE', slide.id, {
    name: 'Title',
    x: 100,
    y: 100,
    width: 600,
    height: 80,
    fills: fill,
    animation: { ...defaultLayerAnimation(0), style: 'FADE', trigger: 'AFTER_PREVIOUS' }
  })
  const box = graph.createNode('RECTANGLE', slide.id, {
    name: 'Box',
    x: 100,
    y: 300,
    width: 200,
    height: 100,
    fills: fill,
    animation: defaultLayerAnimation(1)
  })
  return { graph, slide, title, box }
}

/** A layer's opacity and horizontal move as the page shows it, its animations at `ms` if given. */
function shown(page: Page, id: string, ms?: number) {
  return page
    .locator(`[data-open-pencil-node-id="${id}"]`)
    .first()
    .evaluate((layer, at) => {
      if (at !== undefined)
        for (const animation of layer.getAnimations()) {
          animation.pause()
          animation.currentTime = at
        }
      const style = getComputedStyle(layer)
      const x = style.translate === 'none' ? 0 : Number.parseFloat(style.translate)
      return { opacity: Number(style.opacity), x }
    }, ms)
}

test('an exported slide plays its build: the first step as it appears, the next on a click', async ({
  page
}) => {
  const { graph, slide, title, box } = deck()
  const { html } = await renderNodesToHTML(graph, [slide.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)

  // The title's fade, sampled across its step, follows the presenter's frames.
  const animation = title.animation ?? defaultLayerAnimation(0)
  for (const seconds of [0.1, 0.2, 0.3, 0.45]) {
    const played = await shown(page, title.id, seconds * 1000)
    const drawn = layerFrameAt(animation, animation.easing, seconds, animation.duration)
    expect.soft(Math.abs(played.opacity - drawn.opacity), `title at ${seconds}s`).toBeLessThan(0.01)
  }

  // The box waits, hidden at the left, for the click that plays its step.
  expect(await shown(page, box.id)).toEqual({ opacity: 0, x: -300 })
  await page
    .locator(`[data-open-pencil-node-id="${slide.id}"]`)
    .click({ position: { x: 900, y: 900 } })
  await expect.poll(() => shown(page, box.id)).toEqual({ opacity: 1, x: 0 })
})

test('the arrow key plays the next step too', async ({ page }) => {
  const { graph, slide, box } = deck()
  const { html } = await renderNodesToHTML(graph, [slide.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}</body>`)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => shown(page, box.id)).toEqual({ opacity: 1, x: 0 })
})

test('two exported slides on one page still play one step a click', async ({ page }) => {
  const { graph, slide, box } = deck()
  graph.createNode('RECTANGLE', slide.id, {
    name: 'Second box',
    y: 500,
    width: 200,
    height: 100,
    animation: defaultLayerAnimation(2)
  })
  const { html } = await renderNodesToHTML(graph, [slide.id], { html: 'fragment' })
  await page.setContent(`<body style="margin: 0">${html}${html}</body>`)
  const second = graph.getChildren(slide.id).at(-1)?.id ?? ''
  await page
    .locator(`[data-open-pencil-node-id="${slide.id}"]`)
    .first()
    .click({ position: { x: 900, y: 900 } })
  await expect.poll(() => shown(page, box.id)).toEqual({ opacity: 1, x: 0 })
  expect(await shown(page, second)).toEqual({ opacity: 0, x: -300 })
})
