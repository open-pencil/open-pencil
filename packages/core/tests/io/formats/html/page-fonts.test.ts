import { describe, expect, spyOn, test } from 'bun:test'
import { join } from 'node:path'

import type { DesignDocument, DesignResourceFetch } from '@open-pencil/dom-css'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { readHTMLDocument } from '#core/io/formats/html/import'
import { loadPageFontFaces } from '#core/io/formats/html/page-fonts'
import { fontManager } from '#core/text/font/manager'

const FONT_URL = 'https://site.example.test/fonts/brand.ttf'

function page(family: string, sources: string[]): DesignDocument {
  return {
    type: 'document',
    children: [
      {
        type: 'element',
        tagName: 'p',
        attrs: {},
        children: [{ type: 'text', text: 'Hello' }],
        computedStyle: { 'font-family': `"${family}", sans-serif` }
      }
    ],
    fontFaces: [{ family, weight: 400, italic: false, sources }]
  }
}

describe('a page’s own fonts', () => {
  test('loads the faces its text uses, from the first source in a readable format', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const requested: string[] = []
    const fetch: DesignResourceFetch = async (url) => {
      requested.push(url)
      // An EOT first, as old icon fonts list, which the font manager does not read.
      if (url.endsWith('.eot')) return { url, bytes: new Uint8Array([1, 2, 3, 4]) }
      return url === FONT_URL ? { url, bytes: font } : null
    }

    const families = await loadPageFontFaces(
      page('Page Brand Sans', ['https://site.example.test/fonts/brand.eot', FONT_URL]),
      fetch
    )

    expect([...families.values()]).toEqual(['Page Brand Sans'])
    expect(requested).toEqual(['https://site.example.test/fonts/brand.eot', FONT_URL])
    expect(await fontManager.loadFont('Page Brand Sans', 'Regular')).not.toBeNull()
  })

  test('leaves out the faces of families no text uses', async () => {
    const requested: string[] = []
    const styled = page('Used Sans', [])
    styled.fontFaces = [{ family: 'Unused Sans', weight: 400, italic: false, sources: [FONT_URL] }]

    await loadPageFontFaces(styled, async (url) => {
      requested.push(url)
      return null
    })

    expect(requested).toEqual([])
  })

  test('sets text in the font the page serves, over the editor’s family of that name', async () => {
    const editors = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
    const pages = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    await fontManager.markLoaded('Shared Sans', 'Regular', editors)
    const requested: string[] = []

    await loadPageFontFaces(page('Shared Sans', [FONT_URL]), async (url) => {
      requested.push(url)
      return { url, bytes: pages }
    })

    // The page's file is what the page draws with; the editor's may be another design.
    expect(requested).toEqual([FONT_URL])
    expect(fontManager.loadedData('Shared Sans', 'Regular')?.byteLength).toBe(pages.byteLength)
  })

  test('takes a font the page loads from Google Fonts from the editor’s own copy', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).arrayBuffer()
    await fontManager.markLoaded('Provider Sans', 'Regular', font)
    const requested: string[] = []
    const subset = 'https://fonts.gstatic.com/s/providersans/v1/latin.woff2'
    // Google Fonts serves the family, from where the page loads it.
    const serves = spyOn(fontManager, 'servesFontFile').mockImplementation(
      async (_family, url) => url === subset
    )

    const families = await loadPageFontFaces(page('Provider Sans', [subset]), async (url) => {
      requested.push(url)
      return null
    }).finally(() => serves.mockRestore())

    expect([...families.values()]).toEqual(['Provider Sans'])
    expect(requested).toEqual([])
  })

  test('tries a rule’s sources in the page’s order, its own file before a provider’s', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const editor = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).arrayBuffer()
    await fontManager.markLoaded('Ordered Sans', 'Regular', editor, 'google')
    const own = 'https://site.example.test/fonts/ordered.ttf'
    const provided = 'https://fonts.gstatic.com/s/orderedsans/v1/latin.woff2'
    const serves = spyOn(fontManager, 'servesFontFile').mockImplementation(
      async (_family, url) => url === provided
    )
    const requested: string[] = []

    try {
      await loadPageFontFaces(page('Ordered Sans', [own, provided]), async (url) => {
        requested.push(url)
        return { url, bytes: font }
      })
    } finally {
      serves.mockRestore()
    }

    // The browser uses the first source it can read, the page's own file.
    expect(requested).toEqual([own])
    expect(fontManager.loadedData('Ordered Sans', 'Regular')?.byteLength).toBe(font.byteLength)
  })

  test('loads every subset a page splits one face into', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const subsets = [
      'https://site.example.test/fonts/latin.ttf',
      'https://site.example.test/fonts/greek.ttf'
    ]
    const requested: string[] = []
    const styled = page('Page Subset Sans', [subsets[0]])
    styled.fontFaces = subsets.map((url) => ({
      family: 'Page Subset Sans',
      weight: 400,
      italic: false,
      sources: [url]
    }))

    await loadPageFontFaces(styled, async (url) => {
      requested.push(url)
      return { url, bytes: font }
    })

    expect(requested).toEqual(subsets)
    // The later subset joins the first as a file the face draws its other characters from.
    expect(fontManager.shardData('Page Subset Sans', 'Regular')).toHaveLength(1)
  })

  test('passes over a source that does not decode for the next one', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const broken = 'https://site.example.test/fonts/broken.woff2'
    // A WOFF2 header over bytes that do not decompress.
    const bytes = new Uint8Array(64)
    bytes.set(new TextEncoder().encode('wOF2'))
    bytes.set([0, 1, 0, 0], 4)

    const families = await loadPageFontFaces(
      page('Page Fallback Sans', [broken, FONT_URL]),
      async (url) => (url === broken ? { url, bytes } : { url, bytes: font })
    )

    expect([...families.values()]).toEqual(['Page Fallback Sans'])
  })

  test('registers nothing once its import is cancelled', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const cancel = new AbortController()

    const loading = loadPageFontFaces(
      page('Page Cancelled Sans', [FONT_URL]),
      async (url) => {
        // The import is cancelled while the font is on its way.
        cancel.abort()
        return { url, bytes: font }
      },
      cancel.signal
    )

    await expect(loading).rejects.toThrow()
    expect(await fontManager.loadFont('Page Cancelled Sans', 'Regular')).toBeNull()
  })

  test('draws every weight a variable page font reaches from it', async () => {
    const font = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()

    await loadPageFontFaces(page('Page Variable Sans', [FONT_URL]), async (url) => ({
      url,
      bytes: font
    }))

    // The rule names one weight; headings at 600 draw from the same file, as the browser draws them,
    // once the import loads the faces its text uses.
    expect((await fontManager.loadFont('Page Variable Sans', 'SemiBold'))?.byteLength).toBe(
      font.byteLength
    )
  })

  test('keeps a weight another rule names in that rule’s own file', async () => {
    const variable = await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes()
    const bold = await Bun.file(join(FIXTURES, 'fonts', 'InterRegular-Faces.ttf')).bytes()
    const styled = page('Page Named Bold Sans', ['https://site.test/variable.ttf'])
    styled.fontFaces?.push({
      family: 'Page Named Bold Sans',
      weight: 700,
      italic: false,
      sources: ['https://site.test/bold.ttf']
    })

    await loadPageFontFaces(styled, async (url) => ({
      url,
      bytes: url.endsWith('bold.ttf') ? bold : variable
    }))

    // The variable file reaches 700, but the page names Bold's file itself, as the browser uses it.
    expect((await fontManager.loadFont('Page Named Bold Sans', 'Bold'))?.byteLength).toBe(
      bold.byteLength
    )
    expect((await fontManager.loadFont('Page Named Bold Sans', 'SemiBold'))?.byteLength).toBe(
      variable.byteLength
    )
  })
})

describe('a page’s font split into subsets, read with the HTML engine', () => {
  const fonts = {
    'fonts/latin.ttf': join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf'),
    'fonts/arabic.ttf': join(FIXTURES, 'fonts', 'NotoNaskhArabic-Regular.ttf')
  }
  const readAsset = async (path: string) =>
    path in fonts ? Bun.file(fonts[path as keyof typeof fonts]).bytes() : null

  /**
   * The width of a word set in `family`, which the page's rules load from `files`, in that order,
   * the file `late` arriving after the others.
   */
  async function wordWidth(family: string, files: (keyof typeof fonts)[], late?: string) {
    const ranges: Record<keyof typeof fonts, string> = {
      'fonts/latin.ttf': 'U+0000-00FF',
      'fonts/arabic.ttf': 'U+0600-06FF'
    }
    const rules = files.map(
      (file) =>
        `@font-face { font-family: '${family}'; src: url(${file}); unicode-range: ${ranges[file]} }`
    )
    const { graph, styled } = await readHTMLDocument(
      `<style>${rules.join('\n')}</style>
      <p style="font: 14px '${family}'; width: fit-content; margin: 0">Colors</p>`,
      {
        readAsset: async (path) => {
          if (path === late) await Bun.sleep(50)
          return readAsset(path)
        }
      }
    )
    const text = graph.flattenTree(graph.getPages()[0].id).find(({ node }) => node.type === 'TEXT')
    const paragraph = styled.children.find((child) => child.type === 'element')
    const engine = paragraph?.type === 'element' ? paragraph.layout?.box.width : undefined
    return { layer: text?.node.width, engine }
  }

  test('sets its text in the subset that holds it, whichever subset loads first', async () => {
    const whole = await wordWidth('OpenPencil Whole', ['fonts/latin.ttf'])
    expect(whole.layer).toBeGreaterThan(0)
    expect(
      await wordWidth('OpenPencil Latin First', ['fonts/latin.ttf', 'fonts/arabic.ttf'])
    ).toEqual(whole)
    expect(
      await wordWidth('OpenPencil Arabic First', ['fonts/arabic.ttf', 'fonts/latin.ttf'])
    ).toEqual(whole)
  })

  test('lays out with a subset a later page loads for a face an earlier page loaded', async () => {
    const family = 'OpenPencil Later Subset'
    const whole = await wordWidth('OpenPencil Latin Alone', ['fonts/latin.ttf'])
    await wordWidth(family, ['fonts/arabic.ttf'])
    expect(await wordWidth(family, ['fonts/arabic.ttf', 'fonts/latin.ttf'])).toEqual(whole)
  })

  test('takes its first rule’s file as its own, though another of its files loads first', async () => {
    const family = 'OpenPencil Arabic Late'
    const whole = await wordWidth('OpenPencil Latin Only', ['fonts/latin.ttf'])
    const split: (keyof typeof fonts)[] = ['fonts/arabic.ttf', 'fonts/latin.ttf']
    expect(await wordWidth(family, split, 'fonts/arabic.ttf')).toEqual(whole)
    const size = async (file: keyof typeof fonts) => (await Bun.file(fonts[file]).bytes()).length
    expect(fontManager.loadedData(family, 'Regular')?.byteLength).toBe(await size(split[0]))
    expect(fontManager.shardData(family, 'Regular').map((data) => data.byteLength)).toContain(
      await size(split[1])
    )
  })
})
