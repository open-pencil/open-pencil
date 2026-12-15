import { settle } from '#guide-images/app'
import { CLOUD_ORIGIN, MAIN_DOCUMENT, openDocument, showServerAs, TEAM } from '#guide-images/cloud'
import { picture, type Shot } from '#guide-images/shots/shared'
import type { Page } from '@playwright/test'

/** Opens Home on a place in its sidebar. */
export async function openHome(page: Page, place: string) {
  await page.goto(`${CLOUD_ORIGIN}/`)
  await page
    .getByRole('navigation', { name: 'Locations' })
    .getByRole('button', { name: place })
    .click()
  await settle(page)
  // Thumbnails load after the list.
  await page.waitForTimeout(2000)
}

/** The whole window. */
export async function windowPicture(page: Page) {
  const size = page.viewportSize()
  if (!size) throw new Error('The window has no size')
  await showServerAs(page)
  return picture(page, { x: 0, y: 0, ...size }, 0)
}

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  home: {
    cloud: true,
    window: { width: 1280, height: 640 },
    async take(page) {
      await openHome(page, TEAM)
      return windowPicture(page)
    }
  },
  'version-history': {
    cloud: true,
    window: { width: 1280, height: 640 },
    async take(page, cloud) {
      await openDocument(page, cloud.documents[MAIN_DOCUMENT])
      await page.keyboard.press('Shift+1')
      await page.getByRole('menuitem', { name: 'File', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Show version history' }).click()
      // The menu bar keeps focus once its menu closes, which would ring File.
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      })
      await page.mouse.move(1100, 560)
      await settle(page)
      await page.waitForTimeout(1500)
      return windowPicture(page)
    }
  },
  trash: {
    cloud: true,
    window: { width: 1280, height: 480 },
    async take(page) {
      await openHome(page, 'Trash')
      return windowPicture(page)
    }
  }
}
