import { boxOf, settle } from '#guide-images/app'
import { CLOUD_ORIGIN, showServerAs } from '#guide-images/cloud'
import { PANEL_RADIUS, picture, type Shot } from '#guide-images/shots/shared'
import type { Page } from '@playwright/test'

/** A dialog without its own border, which the card draws. */
export async function dialogPicture(page: Page, name: string | RegExp) {
  await showServerAs(page)
  const box = await boxOf(page.getByRole('dialog', { name }))
  const clip = { x: box.x + 1, y: box.y + 1, width: box.width - 2, height: box.height - 2 }
  return picture(page, clip, PANEL_RADIUS)
}

/** Opens Settings on its Cloud tab, from Home. */
async function openCloudSettings(page: Page) {
  await page.goto(`${CLOUD_ORIGIN}/`)
  await page.getByRole('navigation', { name: 'Locations' }).waitFor()
  await page.keyboard.press('ControlOrMeta+Comma')
  await page.getByRole('tab', { name: 'Cloud' }).click()
  await settle(page)
}

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  connect: {
    cloud: true,
    async take(page) {
      await openCloudSettings(page)
      await page.getByRole('button', { name: 'Connect a server' }).click()
      const dialog = page.getByRole('dialog', { name: 'Connect to OpenPencil Cloud' })
      await dialog.getByRole('radio', { name: /Your team’s server/ }).click()
      await dialog
        .getByRole('textbox', { name: 'Server address' })
        .fill('https://cloud.example.com')
      // Keep the pointer and focus off the choices, so none shows hovered or focused.
      await dialog.getByRole('heading').click()
      await page.mouse.move(0, 0)
      await settle(page)
      return dialogPicture(page, 'Connect to OpenPencil Cloud')
    }
  },
  servers: {
    cloud: true,
    async take(page) {
      await openCloudSettings(page)
      await page.getByRole('button', { name: /^Options for / }).click()
      await settle(page)
      return dialogPicture(page, 'Settings')
    }
  }
}
