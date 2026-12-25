import type { DesignDocument, DesignElement, DesignNode } from '@open-pencil/dom-css'
import type * as DOMCSSBrowserModule from '@open-pencil/dom-css/browser'

import { pageModule } from '#tests/helpers/runner/browser/handle'

import { expect, test } from '../fixtures'

const SITE = 'https://site.test'
const PICTURE = `${SITE}/pictures/hero.svg`
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="30"></svg>'

/** A page that names its files as most sites do, by addresses relative to its own. */
const HTML = `
  <link rel="stylesheet" href="/styles/site.css">
  <style>@import "own.css"; #embedded { background-image: url("../pictures/hero.svg") }
    [src="../pictures/hero.svg"] { opacity: 0.5 }</style>
  <p id="linked">Linked</p>
  <p id="imported">Imported</p>
  <p id="embedded">Embedded</p>
  <p id="inline" style="background-image: url(/pictures/hero.svg)">Inline</p>
  <img id="picture" src="../pictures/hero.svg">
`

function elementsById(nodes: readonly DesignNode[]): Map<string, DesignElement> {
  const found = new Map<string, DesignElement>()
  for (const node of nodes) {
    if (node.type !== 'element') continue
    if (node.attrs.id) found.set(node.attrs.id, node)
    for (const [id, child] of elementsById(node.children)) found.set(id, child)
  }
  return found
}

test('a page brings its files by relative address where the policy refuses <base>', async ({
  page,
  baseURL
}) => {
  if (!baseURL) throw new Error('App tests require a configured baseURL')
  // The desktop app's policy, which the measuring frame inherits; the test server sends none.
  await page.route(`${new URL(baseURL).origin}/`, async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': "base-uri 'self'" }
    })
  })
  const files: Record<string, { contentType: string; body: string }> = {
    '/styles/site.css': { contentType: 'text/css', body: '#linked { color: rgb(1, 2, 3) }' },
    '/blog/own.css': { contentType: 'text/css', body: '#imported { color: rgb(4, 5, 6) }' },
    '/pictures/hero.svg': { contentType: 'image/svg+xml', body: SVG }
  }
  await page.route(`${SITE}/**`, async (route) => {
    const file = files[new URL(route.request().url()).pathname]
    await route.fulfill(file ?? { status: 404 })
  })
  await page.goto('/')

  const refused = await page.evaluate(() => {
    const base = document.createElement('base')
    base.href = 'https://site.test/'
    document.head.append(base)
    const { baseURI } = document
    base.remove()
    return !baseURI.startsWith('https://site.test/')
  })
  expect(refused).toBe(true)

  const browserModule = await pageModule<typeof DOMCSSBrowserModule>(
    page,
    '@open-pencil/dom-css/browser'
  )
  const styled: DesignDocument = await browserModule.evaluate(
    ({ browserHTMLToDesignDocument }, { html, url }) =>
      browserHTMLToDesignDocument(html, {
        baseURL: url,
        importLinkedStylesheets: true,
        compute: { layout: true, viewport: { width: 800, height: 600 } }
      }),
    { html: HTML, url: `${SITE}/blog/post.html` }
  )

  const elements = elementsById(styled.children)
  expect(elements.get('linked')?.computedStyle?.color).toBe('rgb(1, 2, 3)')
  expect(elements.get('imported')?.computedStyle?.color).toBe('rgb(4, 5, 6)')
  for (const id of ['embedded', 'inline']) {
    expect(elements.get(id)?.computedStyle?.['background-image']).toBe(`url("${PICTURE}")`)
  }
  // Sheets match the address as the page writes it.
  expect(elements.get('picture')?.computedStyle?.opacity).toBe('0.5')
  expect(elements.get('picture')?.layout?.box).toMatchObject({ width: 50, height: 30 })
})
