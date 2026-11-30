import { test as base, expect, type Locator, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { fetchTour } from '#tests/helpers/demo'

/** Downloading the tour has its own budget: it runs once per worker, not inside one test. */
const TOUR_DOWNLOAD_TIMEOUT_MS = 60_000

type WorkerFixtures = {
  /** The Cloud gallery's tour, fetched once per worker; open it with `openTour`. */
  tour: number[]
}

const test = base.extend<object, WorkerFixtures>({
  tour: [
    async ({ browser }, use) => {
      const page = await browser.newPage()
      await page.goto('/?test')
      const tour = await fetchTour(page)
      await page.close()
      await use(tour)
    },
    { scope: 'worker', timeout: TOUR_DOWNLOAD_TIMEOUT_MS }
  ]
})

export function useEditorSetup(url = '/?test') {
  let page: Page
  let canvas: CanvasHelper

  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage()
    await page.goto(url)
    canvas = new CanvasHelper(page)
    await canvas.waitForInit()
  })

  test.afterAll(async () => {
    if (page) await page.close()
  })

  return {
    get page() {
      return page
    },
    get canvas() {
      return canvas
    }
  }
}

export function useEditorSetupWithClear(url = '/?test') {
  const ctx = useEditorSetup(url)

  test.beforeEach(async () => {
    await ctx.canvas.clearCanvas()
  })

  return ctx
}

export async function expectInViewport(page: Page, locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Expected visible element to have a bounding box')

  const viewport = page.viewportSize()
  if (!viewport) throw new Error('Expected page to have a viewport')

  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
}

export { test, expect }
