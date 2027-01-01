import type { Page, Route } from '@playwright/test'

/**
 * Google Fonts as a page reaches it: its list through the Cloud server, the rest directly.
 * Route-owned counts live in the runner, not on window or in a patched fetch.
 */
export async function mockGoogleFonts(page: Page, families = ['Inter', 'OpenPencil Google Font']) {
  const counts = { metadata: 0, previews: 0 }
  const pattern =
    /^https:\/\/(fonts\.openpencil\.test\/|cloud\.openpencil\.dev\/api\/fonts\/google$|fonts\.googleapis\.com\/css2)/
  const headers = { 'access-control-allow-origin': '*' }
  async function handle(route: Route) {
    const url = new URL(route.request().url())
    if (url.hostname === 'fonts.openpencil.test') {
      counts.previews++
      await route.fulfill({ headers, body: Buffer.alloc(8) })
    } else if (url.hostname === 'cloud.openpencil.dev') {
      counts.metadata++
      await route.fulfill({
        headers,
        json: {
          familyMetadataList: families.map((family) => ({ family, axes: [], fonts: { '400': {} } }))
        }
      })
    } else {
      const family = url.searchParams.get('family')?.split(':')[0] ?? 'Inter'
      await route.fulfill({
        headers,
        contentType: 'text/css',
        body: `@font-face { font-family: '${family}'; font-style: normal; font-weight: 400; src: url(https://fonts.openpencil.test/${encodeURIComponent(family)}.ttf) format('truetype'); }`
      })
    }
  }
  await page.route(pattern, handle)
  return { counts, dispose: () => page.unroute(pattern, handle) }
}
