import { describe, expect, spyOn, test } from 'bun:test'
import { join } from 'node:path'

import { fakeGoogleFonts, type GoogleFontFile } from '#core-tests/helpers/google-fonts'

import { isVariableFont, isWOFF2, WebFontResolver, type WebFontStore } from '@open-pencil/core/text'
import { FIXTURES } from '@open-pencil/test-support/paths'

const FONT_URL = 'https://fonts.gstatic.com/s/test/faces.woff2'

interface Family {
  family: string
  axes: { tag: string; min: number; max: number }[]
}

/**
 * A resolver whose Google Fonts serves `families`, and Material Symbols from its icon catalogue,
 * every face as the variable WOFF2 fixture. It records each CSS request.
 */
async function googleResolver(
  families: Family[],
  icons: string[] = [],
  served: Omit<GoogleFontFile, 'data'>[] = [{ url: FONT_URL }]
) {
  const woff2 = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Faces.woff2')).arrayBuffer()
  const files = served.map((file) => ({ ...file, data: woff2 }))
  const google = fakeGoogleFonts(
    families.map((family) => ({ ...family, weights: [400, 700], files })),
    icons.map((family) => ({ family, files }))
  )
  const downloads: string[] = []
  const resolver = new WebFontResolver()
  resolver.setEnabled({ google: true })
  resolver.setRemoteFetch((input, init) => {
    const url = String(input)
    if (url.startsWith('https://fonts.gstatic.com/'))
      downloads.push(url.slice(url.lastIndexOf('/') + 1))
    return google.fetch(input, init)
  })
  return { resolver, requests: google.stylesheets, downloads }
}

/**
 * Google's files of a family split as it splits a Latin family with a CJK shard: a Latin file, a
 * numbered shard, and the file it cuts to the characters a `text=` stylesheet asks for.
 */
const SPLIT_FILES: Omit<GoogleFontFile, 'data'>[] = [
  {
    url: 'https://fonts.gstatic.com/s/test/latin.woff2',
    subset: 'latin',
    range: 'U+0000-00FF',
    served: 'whole'
  },
  {
    url: 'https://fonts.gstatic.com/s/test/shard.woff2',
    subset: '[1]',
    range: 'U+3000-30FF',
    served: 'whole'
  },
  { url: 'https://fonts.gstatic.com/s/test/cut.woff2', served: 'cut' }
]

/**
 * A resolver whose Fontsource serves `family` as it serves a variable CJK family: a Latin file, and
 * its Japanese subset in numbered unicode-range shards with no file of the subset's own. It records
 * the font files downloaded.
 */
async function fontsourceResolver(family: string) {
  const woff2 = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Faces.woff2')).arrayBuffer()
  const id = family.toLowerCase().replaceAll(' ', '-')
  const downloads: string[] = []
  const resolver = new WebFontResolver()
  resolver.setEnabled({ fontsource: true })
  resolver.setRemoteFetch(async (input) => {
    const url = String(input)
    if (url === 'https://api.fontsource.org/v1/fonts')
      return Response.json([
        {
          id,
          family,
          subsets: ['japanese', 'latin'],
          weights: [100, 400, 900],
          styles: ['normal'],
          defSubset: 'latin',
          variable: true,
          category: 'sans-serif'
        }
      ])
    if (url === `https://api.fontsource.org/v1/variable/${id}`)
      return Response.json({
        axes: { wght: { default: '400', min: '100', max: '900', step: '1' } }
      })
    if (url === `https://api.fontsource.org/v1/fonts/${id}`)
      return Response.json({
        unicodeRange: { '[0]': 'U+4e00-4fff', '[1]': 'U+3000-30ff', latin: 'U+0000-00ff' },
        variants: {}
      })
    if (url.startsWith('https://cdn.jsdelivr.net/')) {
      downloads.push(url.slice(url.lastIndexOf('/') + 1))
      return new Response(woff2.slice(0))
    }
    return new Response(null, { status: 404 })
  })
  return { resolver, downloads }
}

/** A store held in memory, as the desktop app holds one on disk between sessions. */
function memoryStore(): WebFontStore & { items: Map<string, unknown> } {
  const items = new Map<string, unknown>()
  return {
    items,
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => {
      items.set(key, structuredClone(value))
    },
    getItemRaw: async (key) => items.get(key) ?? null,
    setItemRaw: async (key, value) => {
      items.set(key, value)
    }
  }
}

/** A store holding what a resolver downloaded for `family` drawing "Hello". */
async function storedFamily(family: string) {
  const store = memoryStore()
  const first = await googleResolver([{ family, axes: [] }], [], SPLIT_FILES)
  first.resolver.setStore(store)
  await first.resolver.fetchFont([family], 'Regular', 'Hello')
  // The file is stored off the load's path.
  await Promise.resolve()
  return store
}

/** A resolver reading `store` with Google turned on and no network, recording what it asks. */
function offlineResolver(store: WebFontStore) {
  const resolver = new WebFontResolver()
  resolver.setEnabled({ google: true })
  resolver.setStore(store)
  const requests: string[] = []
  resolver.setRemoteFetch(async (input) => {
    requests.push(String(input))
    throw new TypeError('offline')
  })
  return { resolver, requests }
}

describe('web fonts', () => {
  test('downloads the files of a split family that hold the characters asked for', async () => {
    const family = 'Web Font Test Shards'
    const { resolver, downloads } = await fontsourceResolver(family)
    // ボ is in the second Japanese shard; A in the Latin file.
    await resolver.fetchFont([family], 'Regular', 'Aボ')
    expect(downloads.toSorted()).toEqual(['1-wght-normal.woff2', 'latin-wght-normal.woff2'])
  })

  test('downloads only the default file of a split family for characters no file holds', async () => {
    const family = 'Web Font Test Shards Uncovered'
    const { resolver, downloads } = await fontsourceResolver(family)
    // 語 asks for the Japanese shards, but the ones served stop short of it.
    await resolver.fetchFont([family], 'Regular', '語')
    expect(downloads).toEqual(['latin-wght-normal.woff2'])
  })

  test('downloads Google’s Latin file whole for Latin text, not a file cut to it', async () => {
    const family = 'Web Font Test Latin'
    const { resolver, requests, downloads } = await googleResolver(
      [{ family, axes: [] }],
      [],
      SPLIT_FILES
    )
    await resolver.fetchFont([family], 'Regular', 'Hello world')
    expect(downloads).toEqual(['latin.woff2'])
    expect(requests.some((url) => url.searchParams.has('text'))).toBe(false)
  })

  test('asks Google to cut a file only for the characters no language file holds', async () => {
    const family = 'Web Font Test Cut'
    const { resolver, requests, downloads } = await googleResolver(
      [{ family, axes: [] }],
      [],
      SPLIT_FILES
    )
    // ボ is in the numbered shard, which Google would serve as one of a hundred.
    await resolver.fetchFont([family], 'Regular', 'Aボ')
    expect(downloads).toEqual(['latin.woff2', 'cut.woff2'])
    expect(requests.map((url) => url.searchParams.get('text'))).toContain('ボ')
  })

  test('loads a font served as WOFF2 as the TrueType font it holds', async () => {
    const family = 'Web Font Test WOFF2'
    const { resolver } = await googleResolver([{ family, axes: [] }])
    const font = (await resolver.fetchFont([family], 'Regular', ''))?.buffers[0]
    expect(font).toBeDefined()
    if (!font) return
    expect(isWOFF2(font)).toBe(false)
    expect(isVariableFont(font)).toBe(true)
  })

  test('asks Google for a variable family whole, every axis in the range Google lists', async () => {
    const family = 'Web Font Test Variable'
    const { resolver, requests } = await googleResolver([
      {
        family,
        axes: [
          { tag: 'opsz', min: 14, max: 32 },
          { tag: 'wght', min: 100, max: 900 }
        ]
      }
    ])
    await resolver.fetchFont([family], 'Bold', '')
    expect(requests.map((url) => url.searchParams.get('family'))).toContain(
      // unifont asks for the upright slant on the `ital` axis.
      `${family}:ital,opsz,wght@0,14..32,100..900`
    )
  })

  test('asks Google for the one weight of a static family', async () => {
    const family = 'Web Font Test Static'
    const { resolver, requests } = await googleResolver([{ family, axes: [] }])
    await resolver.fetchFont([family], 'Bold', '')
    expect(requests.map((url) => url.searchParams.get('family'))).toContain(
      `${family}:ital,wght@0,700`
    )
  })

  test('loads Material Symbols from Google’s icon catalogue with every axis', async () => {
    const family = 'Material Symbols Rounded'
    const { resolver, requests } = await googleResolver([], [family])
    const font = (await resolver.fetchFont([family], 'ExtraLight', ''))?.buffers[0]
    expect(font && isVariableFont(font)).toBe(true)
    expect(requests.map((url) => url.searchParams.get('family'))).toContain(
      `${family}:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200`
    )
  })

  test('tells a font file a provider serves for a family from a page’s own', async () => {
    const { resolver } = await googleResolver([
      { family: 'Served Sans', axes: [{ tag: 'wght', min: 100, max: 900 }] }
    ])

    // A page loading a subset of the family from Google loads the editor's own family.
    expect(
      await resolver.servesFontFile(
        'Served Sans',
        'https://fonts.gstatic.com/s/servedsans/v1/latin.woff2'
      )
    ).toBe(true)
    expect(
      await resolver.servesFontFile('Served Sans', 'https://site.example.test/fonts/served.woff2')
    ).toBe(false)
  })

  test('serves no font file while the provider is turned off', async () => {
    const { resolver } = await googleResolver([
      { family: 'Off Sans', axes: [{ tag: 'wght', min: 100, max: 900 }] }
    ])
    resolver.setEnabled({})

    expect(
      await resolver.servesFontFile(
        'Off Sans',
        'https://fonts.gstatic.com/s/offsans/v1/latin.woff2'
      )
    ).toBe(false)
  })

  test('loads a stored face again without the network, whatever text it draws', async () => {
    const family = 'Web Font Test Stored'
    const store = await storedFamily(family)
    const { resolver, requests } = offlineResolver(store)

    const font = await resolver.fetchFont([family], 'Regular', 'Other words')
    expect(font?.buffers).toHaveLength(1)
    expect(requests).toEqual([])
    const keys = [...store.items.keys()]
    expect(keys.filter((key) => key.startsWith('fonts:files:'))).toHaveLength(1)
    expect(keys.every((key) => key.startsWith('fonts:'))).toBe(true)
  })

  test('loads a stored face offline after the providers’ stored answers expire', async () => {
    const family = 'Web Font Test Expired'
    const store = await storedFamily(family)
    for (const [key, value] of store.items) {
      if (key.startsWith('fonts:meta:') && value && typeof value === 'object') {
        store.items.set(key, { ...value, expires: 0 })
      }
    }
    const { resolver } = offlineResolver(store)

    const font = await resolver.fetchFont([family], 'Regular', 'Hello')
    expect(font?.buffers).toHaveLength(1)
  })

  test('loads a stored face while every provider is turned off, and asks none', async () => {
    const family = 'Web Font Test Providers Off'
    const store = await storedFamily(family)
    const read: string[] = []
    const getItem = store.getItem
    store.getItem = (key) => {
      read.push(key)
      return getItem(key)
    }
    const { resolver, requests } = offlineResolver(store)
    resolver.setEnabled({})

    const font = await resolver.fetchFont([family], 'Regular', 'Hello')
    expect(font?.buffers).toHaveLength(1)
    expect(requests).toEqual([])
    // Only Google answered before, so no other provider is started from the store.
    expect(read.filter((key) => key.startsWith('fonts:meta:fontsource'))).toEqual([])
  })

  test('downloads as usual from a store that fails to read', async () => {
    const family = 'Web Font Test Broken Store'
    const { resolver, downloads } = await googleResolver([{ family, axes: [] }], [], SPLIT_FILES)
    const failing: WebFontStore = {
      getItem: () => Promise.reject(new Error('disk unavailable')),
      setItem: () => Promise.resolve(),
      getItemRaw: () => Promise.reject(new Error('disk unavailable')),
      setItemRaw: () => Promise.resolve()
    }
    resolver.setStore(failing)

    const font = await resolver.fetchFont([family], 'Regular', 'Hello')
    expect(font?.buffers).toHaveLength(1)
    expect(downloads).toEqual(['latin.woff2'])
  })

  test('downloads a face the store lacks without reporting the store’s miss as an error', async () => {
    const families = [
      { family: 'Web Font Test Kept', axes: [] },
      { family: 'Web Font Test New', axes: [] }
    ]
    const store = memoryStore()
    const first = await googleResolver(families, [], SPLIT_FILES)
    first.resolver.setStore(store)
    await first.resolver.fetchFont(['Web Font Test Kept'], 'Regular', 'Hello')
    await Promise.resolve()

    const { resolver } = await googleResolver(families, [], SPLIT_FILES)
    resolver.setStore(store)
    const errors = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const font = await resolver.fetchFont(['Web Font Test New'], 'Regular', 'Hello')
      expect(font?.buffers).toHaveLength(1)
      expect(errors).not.toHaveBeenCalled()
    } finally {
      errors.mockRestore()
    }
  })

})
