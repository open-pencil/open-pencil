import type { Page } from '@playwright/test'

import { boxOf, buildScene, selectLayer, settle } from '../app.ts'
import { PANEL_RADIUS, picture, type Shot } from './shared.ts'

/**
 * A welcome screen that animates in: the card rises and fades in, keyed, and the badge and the
 * button come in by Figma's motion presets after it.
 */
const WELCOME = `<Frame name="Welcome" w={720} h={480} bg="#EEF0FF" timeline={{ duration: 1.6, loop: false }}>
  <Frame name="Card" x={120} y={96} w={480} h={240} rounded={24} bg="#FFFFFF" p={40} gap={16} flex="col" keyframes={{
    opacity: [{ time: 0, value: 0 }, { time: 0.6, value: 1, easing: "ease-out" }],
    translationY: [{ time: 0, value: 48 }, { time: 0.6, value: 0, easing: "GENTLE_SPRING" }]
  }}>
    <Text size={40} weight={700} font-family="Inter" fill="#14161A">Listen offline</Text>
    <Text size={22} font-family="Inter" fill="#5B6270" w="fill">Save playlists to your phone and play them anywhere.</Text>
  </Frame>
  <Ellipse name="Badge" x={540} y={368} w={56} h={56} bg="#5B5BD6" presets={[{ kind: "scale", offset: 0.5 }]} />
  <Frame name="Button" x={120} y={368} w={200} h={56} rounded={28} bg="#5B5BD6" justify="center" items="center" presets={[{ kind: "opacity", offset: 0.8 }]}>
    <Text size={20} weight={600} font-family="Inter" fill="#FFFFFF">Try it</Text>
  </Frame>
</Frame>`

/**
 * Opens the Motion tab, and with it the timeline under the canvas, then centers the frame in the
 * canvas left above the timeline.
 */
async function openMotion(page: Page) {
  await page.getByTestId('properties-tab-motion').click()
  await page.getByTestId('motion-timeline').waitFor()
  await settle(page)
  await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const frame = store?.graph.getChildren(store.state.currentPageId).at(0)
    if (!store || !frame) throw new Error('No frame')
    store.centerOn(frame.x + frame.width / 2, frame.y + frame.height / 2 + 40, 0.72)
  })
  await settle(page)
}

/** A row of the timeline, by the name it shows. */
const row = (page: Page, name: string) =>
  page.getByTestId('motion-timeline').getByRole('treeitem').filter({ hasText: name }).first()

/** The Motion tab's first section: what the timeline picked. */
async function pickedSection(page: Page) {
  const section = page.getByTestId('motion-panel').locator(':scope > *').first()
  const box = await boxOf(section)
  return picture(page, box, PANEL_RADIUS)
}

/** Puts the playhead of the frame's timeline at `seconds`. */
async function seek(page: Page, seconds: number) {
  await page.evaluate((seconds) => {
    const store = window.openPencil?.getStore?.()
    const frame = store?.graph.getChildren(store.state.currentPageId).at(0)
    if (!store || !frame) throw new Error('No frame')
    store.setMotionPlayhead(frame.id, seconds)
    store.requestRender()
  }, seconds)
  await settle(page)
}

/** The whole window. */
function windowPicture(page: Page) {
  const size = page.viewportSize()
  if (!size) throw new Error('The window has no size')
  return picture(page, { x: 0, y: 0, ...size }, 0)
}

const WINDOW = { width: 1280, height: 800 }

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  timeline: {
    window: WINDOW,
    async take(page) {
      await buildScene(page, WELCOME)
      await selectLayer(page, ['Welcome', 'Card'])
      await openMotion(page)
      await seek(page, 0.3)
      await page.mouse.move(640, 60)
      await settle(page)
      return windowPicture(page)
    }
  },
  easing: {
    window: WINDOW,
    async take(page) {
      await buildScene(page, WELCOME)
      await selectLayer(page, ['Welcome', 'Card'])
      await openMotion(page)
      await row(page, 'Position Y').locator('[data-slot=segment]').first().click()
      await page.mouse.move(640, 60)
      await settle(page)
      return pickedSection(page)
    }
  },
  preset: {
    window: WINDOW,
    async take(page) {
      await buildScene(page, WELCOME)
      await selectLayer(page, ['Welcome', 'Badge'])
      await openMotion(page)
      await page
        .getByTestId('motion-timeline')
        .getByRole('treeitem')
        .locator('[data-slot=preset]')
        .filter({ hasText: 'Scale' })
        .click()
      await page.mouse.move(640, 60)
      await settle(page)
      return pickedSection(page)
    }
  },
  settings: {
    window: WINDOW,
    async take(page) {
      await buildScene(page, WELCOME)
      await openMotion(page)
      await page.getByRole('button', { name: 'Timeline settings' }).click()
      await settle(page)
      const popover = page.getByRole('dialog', { name: 'Timeline settings' })
      return picture(page, await boxOf(popover), PANEL_RADIUS)
    }
  }
}
