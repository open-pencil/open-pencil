import { describe, expect, setSystemTime, test } from 'bun:test'

import { CLOUD_FONT_LISTS, cloudFontListURL } from '#cloud/contract'
import { createCloudCORS } from '#cloud/server/app/cors'
import { createFontRoutes } from '#cloud/server/fonts'
import { createFontListReader } from '#cloud/server/fonts/lists'
import { Hono } from 'hono'

const PAGE = 'https://editor.example'
const { fontshare, google, googleIcons } = CLOUD_FONT_LISTS

/** The routes behind the server's CORS, and the addresses they asked for. */
function fontServer(answer: () => Promise<Response>) {
  const asked: { url: string; init: RequestInit }[] = []
  const app = new Hono().use('/api/*', createCloudCORS(new Set(['https://cloud.example']))).route(
    '/',
    createFontRoutes(
      createFontListReader((url, init) => {
        asked.push({ url, init })
        return answer()
      })
    )
  )
  return { app, asked }
}

describe('font lists', () => {
  test('answer any page with the list it asked for, to keep for a day', async () => {
    const list = { fonts: [{ name: 'Chillax' }], has_more: false }
    const { app, asked } = fontServer(async () =>
      Response.json(list, {
        headers: { 'Set-Cookie': 'guest=1', 'Access-Control-Allow-Origin': 'https://api.example' }
      })
    )

    const response = await app.request(`${fontshare.path}?offset=100&limit=100`, {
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

  test('refuse anything but a page of Fontshare’s list without asking for it', async () => {
    const { app, asked } = fontServer(async () => Response.json({}))
    for (const query of ['offset=-1', 'offset=1e3', 'offset=99999', 'limit=0', 'limit=101']) {
      expect((await app.request(`${fontshare.path}?${query}`)).status).toBe(400)
    }
    expect(asked).toEqual([])
  })

  test('ask Google one fixed address whatever the page adds', async () => {
    const { app, asked } = fontServer(async () => Response.json({ familyMetadataList: [] }))
    await app.request(`${google.path}?key=other`)
    expect(asked.map(({ url }) => url)).toEqual(['https://fonts.google.com/metadata/fonts'])
  })

  test('answer with the families of Google’s icon fonts, without the icons', async () => {
    const { app } = fontServer(
      async () =>
        new Response(`)]}'\n${JSON.stringify({ families: ['Material Icons'], icons: [{}] })}`)
    )
    const response = await app.request(googleIcons.path)
    expect(await response.text()).toBe(`)]}'\n{"families":["Material Icons"]}`)
  })

  test('ask a provider once a day, whoever asks', async () => {
    const { app, asked } = fontServer(async () => Response.json({ familyMetadataList: [] }))
    const start = new Date('2026-12-31T00:00:00Z')
    try {
      setSystemTime(start)
      await app.request(google.path)
      await app.request(google.path)
      expect(asked).toHaveLength(1)
      setSystemTime(new Date('2027-01-01T00:00:01Z'))
      await app.request(google.path)
      expect(asked).toHaveLength(2)
    } finally {
      setSystemTime()
    }
  })

  test('answer a failure, an error page, a redirect, or no answer as unavailable, and keep none', async () => {
    const failures = [
      async () => new Response('down', { status: 500 }),
      async () => new Response('<h1>Down for maintenance</h1>'),
      async () => new Response(null, { status: 302, headers: { Location: 'http://localhost/' } }),
      () => Promise.reject(new Error('unreachable'))
    ]
    for (const failure of failures) {
      const { app, asked } = fontServer(failure)
      const response = await app.request(google.path)
      expect(response.status).toBe(502)
      expect(response.headers.get('Cache-Control')).toBeNull()
      await app.request(google.path)
      expect(asked).toHaveLength(2)
    }
  })

  test('stand in only for the lists pages cannot read', () => {
    const server = 'https://cloud.example'
    const listURL = (url: string) => cloudFontListURL(server, url)
    expect(listURL('https://api.fontshare.com/v2/fonts?offset=0&limit=100')).toBe(
      `${server}/api/fonts/fontshare?offset=0&limit=100`
    )
    expect(listURL('https://fonts.google.com/metadata/fonts')).toBe(`${server}/api/fonts/google`)
    expect(listURL(googleIcons.url)).toStartWith(`${server}/api/fonts/google-icons`)
    expect(listURL('https://api.fontshare.com/v2/css?f[]=chillax@400')).toBeNull()
    expect(listURL('https://fonts.googleapis.com/css2?family=Roboto')).toBeNull()
    expect(listURL('https://fonts.bunny.net/list')).toBeNull()
  })
})
