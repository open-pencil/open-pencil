import { settle } from '#guide-images/app'
import { MAIN_DOCUMENT, openDocument, TEAM } from '#guide-images/cloud'
import { dialogPicture } from '#guide-images/shots/cloud/connect'
import { openHome } from '#guide-images/shots/cloud/documents'
import type { Shot } from '#guide-images/shots/shared'

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  share: {
    cloud: true,
    async take(page, cloud) {
      await openDocument(page, cloud.documents[MAIN_DOCUMENT])
      await page.getByRole('button', { name: 'Share', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: /^Share/ })
      const access = dialog.getByRole('combobox', { name: 'General access' })
      if ((await access.textContent())?.trim() !== 'Anyone with the link') {
        await access.click()
        await page.getByRole('option', { name: 'Anyone with the link' }).click()
      }
      await dialog.getByRole('heading').first().click()
      await page.mouse.move(0, 0)
      await settle(page)
      return dialogPicture(page, /^Share/)
    }
  },
  members: {
    cloud: true,
    async take(page) {
      await openHome(page, TEAM)
      await page.getByRole('button', { name: 'Members' }).click()
      await settle(page)
      await page.mouse.move(0, 0)
      return dialogPicture(page, /Members|Studio/)
    }
  }
}
