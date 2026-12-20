import type { Locator, Page } from '@playwright/test'

/** Chooses bearer authentication in the open connection form of Settings' MCP page. */
export async function chooseBearerAuthentication(page: Page): Promise<void> {
  await authenticationSelect(page).click()
  await page.getByRole('option', { name: 'Bearer token', exact: true }).click()
}

/** How the open connection form signs in to its server. */
export function authenticationSelect(page: Page): Locator {
  return page.getByRole('combobox', { name: 'Authentication', exact: true })
}
