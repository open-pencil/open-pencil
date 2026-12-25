import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page
} from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { fetchTour } from '#tests/helpers/demo'
import { blockedRequests, keepOffline } from '#tests/helpers/network/offline'

/** Downloading the tour has its own budget: it runs once per worker, not inside one test. */
const TOUR_DOWNLOAD_TIMEOUT_MS = 60_000

type WorkerFixtures = {
  /** The Cloud gallery's tour, fetched once per worker; open it with `openTour`. */
  tour: number[]
}

type TestFixtures = {
  /** Fails a test whose request to a service outside the tests could not be answered (`keepOffline`). */
  noOutsideRequests: undefined
}

/** How many refused requests earlier tests already reported, in this worker. */
let reportedRequests = 0

const test = base.extend<TestFixtures, WorkerFixtures>({
  context: async ({ context }, use, testInfo) => {
    // A real-LLM spec checks the provider itself, so it must reach it rather than a cached answer.
    if (!testInfo.tags.includes('@real-llm')) await keepOffline(context)
    await use(context)
  },
  noOutsideRequests: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern, and this one has none.
    async ({}, use) => {
      await use(undefined)
      // A shared page's own setup runs before its first test; whatever it asked for counts here.
      const refused = blockedRequests.slice(reportedRequests)
      reportedRequests = blockedRequests.length
      expect(refused, 'Requests to services outside the tests that failed').toEqual([])
    },
    { auto: true }
  ],
  tour: [
    async ({ browser }, use) => {
      const page = await openPage(browser)
      await page.goto('/?test')
      const tour = await fetchTour(page)
      await page.close()
      await use(tour)
    },
    { scope: 'worker', timeout: TOUR_DOWNLOAD_TIMEOUT_MS }
  ]
})

/**
 * A browser context of a spec's own, for one that drives several at once, such as collaborators.
 * Every context and page a spec opens itself starts here, so all of them share one setup.
 */
/**
 * How long the editor may take to start in a page: CanvasKit, fonts, and the editor, which several
 * workers starting pages at once on a busy machine slow down. Startup has a budget of its own, on
 * top of the test's, so a slow start cannot use up the time the test itself has.
 */
export const APP_BOOT_TIMEOUT_MS = 60_000

/** Adds the editor's startup budget to the running test or hook, once a page starts it. */
export function allowAppBoot(): void {
  const info = test.info()
  info.setTimeout(info.timeout + APP_BOOT_TIMEOUT_MS)
}

export async function openContext(
  browser: Browser,
  options?: BrowserContextOptions
): Promise<BrowserContext> {
  const context = await browser.newContext(options)
  await keepOffline(context)
  return context
}

/** A page of a spec's own, for one that keeps a page across its tests (`useEditorSetup`). */
export async function openPage(browser: Browser, options?: BrowserContextOptions): Promise<Page> {
  const context = await openContext(browser, options)
  const page = await context.newPage()
  // Playwright may have disposed the context already, as a run ends.
  page.once('close', () => {
    void context.close().catch(() => undefined)
  })
  return page
}

/**
 * Opens the editor at `url` in the test's own page and waits for it to start; `clear` also removes
 * the layers the document opens with. Routes, mocks, and a clock the page needs from its first
 * request go on the page before this call.
 */
export async function openEditor(
  page: Page,
  url = '/?test',
  { clear = false }: { clear?: boolean } = {}
): Promise<CanvasHelper> {
  await page.goto(url)
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  if (clear) await canvas.clearCanvas()
  return canvas
}

export interface EditorSetupOptions {
  /**
   * Lets the spec move the page's clock (`page.clock.runFor`) past the editor's delays, debounces,
   * and animations instead of sleeping through them. Time still passes on its own as usual.
   */
  clock?: boolean
}

export function useEditorSetup(url = '/?test', options: EditorSetupOptions = {}) {
  let page: Page
  let canvas: CanvasHelper

  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async ({ browser }) => {
    page = await openPage(browser)
    if (options.clock) await page.clock.install()
    canvas = await openEditor(page, url)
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

/** How far ahead of the page's time the clock stops, past the time it takes to ask the page. */
const HOLD_CLOCK_AHEAD_MS = 1_000

/**
 * Runs `steps` with the page's clock held still, so time moves only by the test's
 * `page.clock.runFor`, and lets it run on afterwards. The page needs `clock: true`.
 */
export async function withHeldClock(page: Page, steps: () => Promise<void>): Promise<void> {
  const pageNow = () => page.evaluate(() => Date.now())
  try {
    try {
      await page.clock.pauseAt((await pageNow()) + HOLD_CLOCK_AHEAD_MS)
    } catch {
      // The page passed the target before the clock got there, and Playwright held it anyway;
      // held, its time stands still, so a target just ahead of it is reached.
      await page.clock.pauseAt((await pageNow()) + 1)
    }
    await steps()
  } finally {
    await page.clock.resume()
  }
}

export function useEditorSetupWithClear(url = '/?test', options: EditorSetupOptions = {}) {
  const ctx = useEditorSetup(url, options)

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
