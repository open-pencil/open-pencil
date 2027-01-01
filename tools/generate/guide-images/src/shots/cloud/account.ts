import { settle } from '#guide-images/app'
import { CLOUD_ORIGIN } from '#guide-images/cloud'
import { dialogPicture } from '#guide-images/shots/cloud/connect'
import { cloudWindowPicture } from '#guide-images/shots/cloud/documents'
import type { Shot } from '#guide-images/shots/shared'
import type { Page } from '@playwright/test'

/** Opens a section of the account pages. */
async function openAccount(page: Page, section: string) {
  await page.goto(`${CLOUD_ORIGIN}/account`)
  await page
    .getByRole('navigation', { name: 'OpenPencil Cloud' })
    .getByRole('button', { name: section })
    .click()
  await settle(page)
}

/** The account pages are narrower than the editor; this window shows one section without empty space. */
const ACCOUNT_WINDOW = { width: 1100, height: 640 }

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  profile: {
    cloud: true,
    window: ACCOUNT_WINDOW,
    async take(page) {
      await openAccount(page, 'Profile')
      return cloudWindowPicture(page)
    }
  },
  security: {
    cloud: true,
    window: { ...ACCOUNT_WINDOW, height: 520 },
    async take(page) {
      await openAccount(page, 'Sign-in and security')
      return cloudWindowPicture(page)
    }
  },
  'new-token': {
    cloud: true,
    async take(page) {
      await openAccount(page, 'Access tokens')
      await page.getByRole('button', { name: 'New token' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('textbox').first().fill('Release pipeline')
      await dialog.getByRole('heading').first().click()
      await settle(page)
      return dialogPicture(page, /token/i)
    }
  }
}
