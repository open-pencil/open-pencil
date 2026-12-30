import type { Locator, Page } from '@playwright/test'

/**
 * The notice above the canvas that a document's missing or substituted faces show. It moves the
 * canvas, and the view pans to keep the drawing in place, so a spec placing its view waits for
 * the notice first.
 */
export function fontNotice(page: Page): Locator {
  return page.getByTestId('font-status-banner')
}
