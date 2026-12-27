import { settle } from '#guide-images/app'
import { menuPicture, picture, type Shot } from '#guide-images/shots/shared'
import type { Page } from '@playwright/test'

/** A slide of the sample deck: its design, its notes, and the layers that build in on clicks. */
interface SampleSlide {
  jsx: string
  notes?: string
  builds?: string[]
}

const TITLE = 'font-family="Inter" fill="#14161A"'
const BODY = 'font-family="Inter" fill="#5B6270"'

function slide(content: string, bg = '#FFFFFF') {
  return `<Frame name="Content" w={1920} h={1080} p={140} gap={56} flex="col" justify="center" bg="${bg}">${content}</Frame>`
}

function point(name: string, text: string) {
  return `<Frame name="${name}" flex="row" gap={32} items="center"><Frame w={28} h={28} rounded={14} bg="#5B5BD6" /><Text size={76} ${BODY}>${text}</Text></Frame>`
}

/** A short product update in two sections: the update, then what comes next. */
const DECK: SampleSlide[][] = [
  [
    {
      jsx: slide(
        `<Text size={200} weight={700} ${TITLE}>Music app</Text><Text size={88} ${BODY}>Spring update</Text>`,
        '#EEF0FF'
      ),
      notes: 'Welcome everyone. This takes about ten minutes.'
    },
    {
      jsx: slide(
        `<Text size={136} weight={700} ${TITLE}>Agenda</Text>${point('Listening', 'What people listened to')}${point('Playlists', 'The new playlist page')}${point('Next', 'What we build next')}`
      ),
      notes: 'Three parts. Questions at the end.',
      builds: ['Listening', 'Playlists', 'Next']
    },
    {
      jsx: slide(
        `<Text size={88} ${BODY}>Listening time</Text><Text size={360} weight={700} fill="#5B5BD6" font-family="Inter">+24%</Text><Text size={76} ${BODY}>since the winter release</Text>`
      ),
      notes: 'Most of the growth came from shared playlists.'
    }
  ],
  [
    {
      jsx: slide(
        `<Text size={136} weight={700} ${TITLE}>Next</Text>${point('Offline', 'Offline listening')}${point('Lyrics', 'Lyrics that follow the song')}`
      ),
      notes: 'Both ship before the summer.'
    },
    {
      jsx: slide(`<Text size={200} weight={700} ${TITLE}>Questions?</Text>`, '#EEF0FF')
    }
  ]
]

/** Makes the open document the sample deck, and returns its slides' IDs in order. */
async function openDeck(page: Page): Promise<string[]> {
  const ids = await page.evaluate(async (sections) => {
    const store = window.openPencil?.getStore?.()
    const run = window.openPencil?.test?.automation
    if (!store || !run) throw new Error('OpenPencil store not initialized')
    for (const layer of store.graph.getChildren(store.state.currentPageId)) {
      store.graph.deleteNode(layer.id)
    }
    store.setDocumentKind('slides')
    const ids: string[] = []
    for (const [index, slides] of sections.entries()) {
      for (const [at, sample] of slides.entries()) {
        const id = store.addSlide(ids.at(-1))
        if (!id) throw new Error('No slide added')
        if (index > 0 && at === 0) store.moveSlides([id], { type: 'section', before: null })
        ids.push(id)
        await run('tool', { name: 'render', args: { jsx: sample.jsx, parent_id: id, x: 0, y: 0 } })
        if (sample.notes) store.setSlideNotes(id, sample.notes)
        const content = store.graph.getChildren(id).at(0)
        for (const name of sample.builds ?? []) {
          const layer = content && store.graph.getChildren(content.id).find((l) => l.name === name)
          if (!layer) throw new Error(`No layer ${name}`)
          await run('tool', {
            name: 'set_animations',
            args: {
              layers: [layer.id],
              animation: { style: 'SLIDE', direction: 'UP', phase: 'IN', trigger: 'ON_CLICK' }
            }
          })
        }
      }
    }
    // The agenda pushes in from the right.
    await run('tool', {
      name: 'set_slides',
      args: { slides: [ids[1]], transition: { style: 'PUSH', direction: 'LEFT' } }
    })
    store.select([])
    store.focusSlide(null)
    store.undo.clear()
    return ids
  }, DECK)
  await settle(page)
  return ids
}

/** Longer than the canvas flashes layers an AI tool drew. */
const EDIT_FLASH_MS = 1000

/** Shows one slide fitted on the stage, or with null the whole deck. */
async function show(page: Page, id: string | null) {
  await page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.focusSlide(id)
    store.state.hoveredNodeId = null
    store.zoomToFit()
    store.requestRender()
  }, id)
  // Off the slides, where nothing on the canvas lights up under the pointer.
  await page.mouse.move(1150, 480)
  // The flash marking layers the tools just drew fades, but only a new frame shows it gone.
  await page.waitForTimeout(EDIT_FLASH_MS)
  await page.evaluate(() => window.openPencil?.getStore?.()?.requestRender())
  await settle(page)
}

async function select(page: Page, ids: string[]) {
  await page.evaluate((ids) => window.openPencil?.getStore?.()?.select(ids), ids)
  await settle(page)
}

/** The whole window. */
function windowPicture(page: Page) {
  const size = page.viewportSize()
  if (!size) throw new Error('The window has no size')
  return picture(page, { x: 0, y: 0, ...size }, 0)
}

const WINDOW = { width: 1280, height: 720 }

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  grid: {
    window: WINDOW,
    async take(page) {
      await openDeck(page)
      await show(page, null)
      return windowPicture(page)
    }
  },
  'slide-view': {
    window: WINDOW,
    async take(page) {
      const ids = await openDeck(page)
      await select(page, [ids[1]])
      await show(page, ids[1])
      return windowPicture(page)
    }
  },
  'slide-menu': {
    async take(page) {
      await openDeck(page)
      await show(page, null)
      const row = page.getByTestId('slides-panel').getByRole('treeitem').nth(2)
      await row.click({ button: 'right' })
      await settle(page)
      return menuPicture(page)
    }
  },
  animate: {
    window: WINDOW,
    async take(page) {
      const ids = await openDeck(page)
      await show(page, ids[1])
      await page.getByTestId('properties-tab-animate').click()
      await settle(page)
      await page
        .getByTestId('animate-step')
        .nth(1)
        .locator('[data-property=animate-step-expand]')
        .click()
      await page.mouse.move(640, 700)
      await settle(page)
      return windowPicture(page)
    }
  },
  'present-menu': {
    async take(page) {
      await openDeck(page)
      await show(page, null)
      await page.getByTestId('slides-present').click()
      await settle(page)
      return menuPicture(page)
    }
  },
  presenter: {
    window: WINDOW,
    async take(page) {
      const ids = await openDeck(page)
      await show(page, ids[1])
      await select(page, [ids[1]])
      await page.getByTestId('slides-present').click()
      const [presenter] = await Promise.all([
        page.context().waitForEvent('page'),
        page.getByTestId('slides-present-notes').click()
      ])
      await presenter.setViewportSize(WINDOW)
      await presenter.getByTestId('presenter-current').waitFor()
      // The agenda's first point comes in.
      await presenter.keyboard.press('ArrowRight')
      // Every slide's picture arrives, one at a time, after the window opens.
      await presenter.waitForFunction((count) => {
        const images = [...document.images]
        return (
          images.length >= count &&
          images.every((image) => image.complete && image.naturalWidth > 0)
        )
      }, DECK.flat().length)
      await presenter.mouse.move(0, 0)
      await settle(presenter)
      return windowPicture(presenter)
    }
  }
}
