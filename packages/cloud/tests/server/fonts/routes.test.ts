import { describe, expect, test } from 'bun:test'

import { CLOUD_FONTSHARE_PATH, cloudFontListURL } from '#cloud/contract'
import { createCloudCORS } from '#cloud/server/app/cors'
import { createFontRoutes } from '#cloud/server/fonts'
import { Hono } from 'hono'

const PAGE = 'https://editor.example'

/** The route behind the server's CORS, and the addresses it asked for. */
function fontServer(answer: () => Promise<Response>) {
  const asked: { url: string; init: RequestInit }[] = []
  const app = new Hono().use('/api/*', createCloudCORS(new Set(['https://cloud.example']))).route(
    '/',
    createFontRoutes((url, init) => {
      asked.push({ url, init })
      return answer()
    })
  )
  return { app, asked }
}

describe('Fontshare list', () => {
  test('answers any page with the page of the list it asked for, to keep for a day', async () => {
    const list = { fonts: [{ name: 'Chillax' }], has_more: false }
    const { app, asked } = fontServer(async () =>
      Response.json(list, {
        headers: { 'Set-Cookie': 'guest=1', 'Access-Control-Allow-Origin': 'https://api.example' }
      })
    )

    const response = await app.request(`${CLOUD_FONTSHARE_PATH}?offset=100&limit=100`, {
      headers: { Origin: PAGE, Cookie: 'session=secret' }
    })

    expect(await response.json()).toEqual(list)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400')
    expect(response.headers.get('Set-Cookie')).toBeNull()
    expect(asked.map(({ url }) => url)).toEqual([
      'https://api.fontshare.com/v2/fonts?offset=100&limit=100'
    ])
    expect(asked[0]?.init.headers).toBeUndefined()
  })

  test('refuses anything but a page of the list without asking Fontshare', async () => {
    const { app, asked } = fontServer(async () => Response.json({}))
    for (const query of ['offset=-1', 'offset=1e3', 'offset=99999', 'limit=0', 'limit=101']) {
      expect((await app.request(`${CLOUD_FONTSHARE_PATH}?${query}`)).status).toBe(400)
    }
    expect(asked).toEqual([])
  })

  test('answers a failure, a redirect, or no answer as unavailable, and lets none be kept', async () => {
    const failures = [
      async () => new Response('down', { status: 500 }),
      async () => new Response(null, { status: 302, headers: { Location: 'http://localhost/' } }),
      () => Promise.reject(new Error('unreachable'))
    ]
    for (const failure of failures) {
      const response = await fontServer(failure).app.request(CLOUD_FONTSHARE_PATH)
      expect(response.status).toBe(502)
      expect(response.headers.get('Cache-Control')).toBeNull()
    }
  })

  test('stands in only for the list pages cannot read', () => {
    const server = 'https://cloud.example'
    expect(cloudFontListURL(server, 'https://api.fontshare.com/v2/fonts?offset=0&limit=100')).toBe(
      `${server}${CLOUD_FONTSHARE_PATH}?offset=0&limit=100`
    )
    expect(cloudFontListURL(server, 'https://api.fontshare.com/v2/css?f[]=chillax@400')).toBeNull()
    expect(cloudFontListURL(server, 'https://fonts.bunny.net/list')).toBeNull()
  })
})
