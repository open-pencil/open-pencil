import { afterEach, describe, expect, test } from 'bun:test'

import { fetchStub } from '@open-pencil/test-support/fetch'

import { browserWebFontFetch, createBrowserWebFontFetch } from '@/app/editor/fonts/browser-fetch'
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('browser web font fetch', () => {
  test('rejects unapproved and non-HTTPS provider URLs', async () => {
    await expect(browserWebFontFetch('https://example.com/font.ttf')).rejects.toThrow(
      'Unsupported web font host'
    )
    await expect(browserWebFontFetch('http://fonts.gstatic.com/font.ttf')).rejects.toThrow(
      'Unsupported web font host'
    )
  })

  test('allows same-origin application resources through the temporary font proxy', async () => {
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(
        async () =>
          new Response(new Uint8Array([1]), {
            headers: { 'content-length': String(36 * 1024 * 1024) }
          })
      ),
      'http://127.0.0.1:4301'
    )
    await expect(fontFetch('http://127.0.0.1:4301/gold-preview.fig')).resolves.toBeInstanceOf(
      Response
    )
  })
  test('returns bounded responses from approved provider hosts', async () => {
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(
        async () =>
          new Response(new Uint8Array([1, 2, 3]), {
            status: 200,
            headers: { 'content-type': 'font/ttf' }
          })
      )
    )

    const response = await fontFetch('https://fonts.gstatic.com/font.ttf')

    expect(response.status).toBe(200)
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3])
  })

  test.each([
    ['Bunny Fonts', 'https://fonts.bunny.net/list'],
    ['Fontshare', 'https://api.fontshare.com/v2/fonts'],
    ['Fontshare files', 'https://cdn.fontshare.com/wf/font.woff2']
  ])('reaches %s', async (_, url) => {
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(async () => new Response(new Uint8Array([1, 2, 3])))
    )

    await expect(fontFetch(url)).resolves.toBeInstanceOf(Response)
  })

  test('asks the Cloud server for the list Fontshare keeps from pages, and nothing else', async () => {
    const asked: string[] = []
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(async (input) => {
        asked.push(new Request(input).url)
        return new Response(new Uint8Array([1]))
      }),
      'https://editor.example',
      'https://cloud.example'
    )

    await fontFetch('https://api.fontshare.com/v2/fonts?offset=0&limit=100')
    await fontFetch('https://api.fontshare.com/v2/css?f[]=chillax@400')

    expect(asked).toEqual([
      'https://cloud.example/api/fonts/fontshare?offset=0&limit=100',
      'https://api.fontshare.com/v2/css?f[]=chillax@400'
    ])
  })

  test.each([
    ['fails', async () => new Response('down', { status: 502 })],
    ['is unreachable', () => Promise.reject(new TypeError('Failed to fetch'))]
  ])(
    'counts a list as missing when the Cloud server %s, so none is asked again',
    async (_, answer) => {
      const fontFetch = createBrowserWebFontFetch(
        fetchStub(answer),
        'https://editor.example',
        'https://cloud.example'
      )
      expect((await fontFetch('https://fonts.google.com/metadata/fonts')).status).toBe(404)
    }
  )

  test('leaves the user agent to the browser, which Google refuses pages to set', async () => {
    const sent: (string | null)[] = []
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(async (input) => {
        if (input instanceof Request) sent.push(input.headers.get('user-agent'))
        return new Response(new Uint8Array([1]))
      })
    )

    await fontFetch('https://fonts.googleapis.com/css2?family=Roboto', {
      headers: { 'user-agent': 'Mozilla/5.0' }
    })

    expect(sent).toEqual([null])
  })

  test('passes cancellation through browser font downloads', async () => {
    const observedSignals: AbortSignal[] = []
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(async (input) => {
        if (input instanceof Request) observedSignals.push(input.signal)
        return new Response(new Uint8Array([1, 2, 3]))
      })
    )
    const abort = new AbortController()

    await fontFetch('https://fonts.gstatic.com/font.ttf', { signal: abort.signal })
    abort.abort()

    expect(observedSignals[0]?.aborted).toBe(true)
  })
  test('rejects provider responses over the font size limit', async () => {
    const fontFetch = createBrowserWebFontFetch(
      fetchStub(
        async () =>
          new Response(null, {
            status: 200,
            headers: { 'content-length': String(9 * 1024 * 1024) }
          })
      )
    )

    await expect(fontFetch('https://cdn.jsdelivr.net/font.ttf')).rejects.toThrow('size limit')
  })
})
