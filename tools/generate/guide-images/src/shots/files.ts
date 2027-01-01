import { settle } from '../app.ts'
import { PANEL_RADIUS, floatingPicture, type Shot } from './shared.ts'

/** The pictures on this page, by name. */
export const SHOTS: Record<string, Shot> = {
  'open-url': {
    async take(page) {
      await page.getByRole('menuitem', { name: 'File', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Open from URL…' }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('textbox').fill('https://example.com')
      await settle(page)
      return floatingPicture(page, dialog, PANEL_RADIUS)
    }
  }
}
