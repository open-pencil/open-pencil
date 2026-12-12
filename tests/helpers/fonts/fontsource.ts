import type { Page, Route } from '@playwright/test'

/** A variable font's axis as Fontsource lists it. */
interface FontsourceAxis {
  min: number
  max: number
  default: number
}

interface FontsourceFixture {
  family: string
  subset: string
  data: Buffer
  format?: 'ttf' | 'otf' | 'woff2'
  /** A variable family's axes; its file is the one Fontsource serves for the weight axis. */
  axes?: Record<string, FontsourceAxis>
}

/** The id a fixture is listed under, which Fontsource's file addresses start with. */
const FIXTURE_ID = 'openpencil-fixture-'

/** Use real font bytes through the browser-enabled provider, without external network requests. */
export async function mockFontsource(page: Page, fixtures: readonly FontsourceFixture[]) {
  const counts = { downloads: 0 }
  const entries = new Map(fixtures.map((fixture, index) => [`${FIXTURE_ID}${index}`, fixture]))
  const pattern =
    /^https:\/\/(api\.fontsource\.org\/v1\/(?:fonts|variable)(?:\/|$)|cdn\.jsdelivr\.net\/fontsource\/fonts\/openpencil-fixture-)/
  const headers = { 'access-control-allow-origin': '*' }
  const fixtureAt = (id: string | undefined) => {
    const fixture = id === undefined ? undefined : entries.get(id)
    if (!fixture) throw new Error('Unknown fixture font')
    return fixture
  }
  async function handle(route: Route) {
    const url = new URL(route.request().url())
    if (url.hostname === 'cdn.jsdelivr.net') {
      // A static file is `<id>.<format>`, a variable one `<id>:vf@<version>/<subset>-wght-normal.woff2`.
      const fixture = fixtureAt(/^\/fontsource\/fonts\/([a-z0-9-]+)[.:]/.exec(url.pathname)?.[1])
      counts.downloads++
      await route.fulfill({
        body: fixture.data,
        contentType: `font/${fixture.format ?? 'ttf'}`,
        headers
      })
    } else if (url.pathname === '/v1/fonts') {
      await route.fulfill({
        headers,
        json: [...entries].map(([id, fixture]) => ({
          id,
          family: fixture.family,
          variable: fixture.axes !== undefined,
          weights: [400],
          styles: ['normal'],
          subsets: [fixture.subset],
          defSubset: fixture.subset
        }))
      })
    } else if (url.pathname.startsWith('/v1/variable/')) {
      const fixture = fixtureAt(url.pathname.split('/').at(-1))
      await route.fulfill({
        headers,
        json: {
          family: fixture.family,
          axes: Object.fromEntries(
            Object.entries(fixture.axes ?? {}).map(([tag, axis]) => [
              tag,
              {
                min: String(axis.min),
                max: String(axis.max),
                default: String(axis.default),
                step: '1'
              }
            ])
          )
        }
      })
    } else {
      const id = url.pathname.split('/').at(-1)
      const fixture = fixtureAt(id)
      const format = fixture.format ?? 'ttf'
      await route.fulfill({
        headers,
        json: {
          unicodeRange: {},
          variants: {
            '400': {
              normal: {
                [fixture.subset]: {
                  url: { [format]: `https://cdn.jsdelivr.net/fontsource/fonts/${id}.${format}` }
                }
              }
            }
          }
        }
      })
    }
  }
  await page.route(pattern, handle)
  return { counts, dispose: () => page.unroute(pattern, handle) }
}
