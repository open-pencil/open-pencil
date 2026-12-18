import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { loadHTMLEngine, rasterImageSize, type HTMLEngineCapture } from '@open-pencil/html-engine'
import { createHTMLEngine } from '@open-pencil/html-engine/styles'
import { FIXTURES } from '@open-pencil/test-support/paths'

const VIEWPORT = { width: 800, height: 600 }

function boxOf(capture: HTMLEngineCapture, id: string) {
  const node = capture.nodes.find((candidate) => candidate.attrs?.id === id)
  if (!node?.box) throw new Error(`No box for #${id}`)
  return node.box
}

/** A baseline JPEG's start: an APP1 Exif segment with `orientation`, then a frame header. */
function jpegHeader(width: number, height: number, orientation: number): Uint8Array {
  const bytes = new Uint8Array(2 + 36 + 19)
  const view = new DataView(bytes.buffer)
  bytes.set([0xff, 0xd8])
  // APP1: marker, length 34, "Exif\0\0", then a little-endian TIFF header and one IFD entry.
  bytes.set([0xff, 0xe1], 2)
  view.setUint16(4, 34)
  bytes.set(
    [...'Exif'].map((c) => c.charCodeAt(0)),
    6
  )
  bytes.set([0x49, 0x49, 0x2a, 0x00], 12)
  view.setUint32(16, 8, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 0x0112, true)
  view.setUint16(24, 3, true)
  view.setUint32(26, 1, true)
  view.setUint16(30, orientation, true)
  // SOF0: marker, length 17, precision, height, width.
  bytes.set([0xff, 0xc0], 38)
  view.setUint16(40, 17)
  bytes[42] = 8
  view.setUint16(43, height)
  view.setUint16(45, width)
  return bytes
}

/** A PNG's signature and IHDR chunk claiming `width`×`height`, which is all the engine reads of it. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  bytes.set(
    [...'IHDR'].map((c) => c.charCodeAt(0)),
    12
  )
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

describe('the HTML engine', () => {
  test('lays out block flow and flexbox as a browser does', async () => {
    const engine = await loadHTMLEngine()
    const capture = await engine.layout(
      `<body style="margin:0">
        <div id="row" style="display:flex;gap:10px;padding:20px">
          <div id="a" style="width:100px;height:50px"></div>
          <div id="b" style="flex:1;height:30px"></div>
        </div>
      </body>`,
      { viewport: VIEWPORT }
    )

    expect(boxOf(capture, 'row')).toEqual([0, 0, 800, 90])
    expect(boxOf(capture, 'a')).toEqual([20, 20, 100, 50])
    expect(boxOf(capture, 'b')).toEqual([130, 20, 650, 30])
  })

  test('reports computed styles that differ from their initial values', async () => {
    const engine = await loadHTMLEngine()
    const capture = await engine.layout(
      '<style>#card { display: flex; background: #ff0000 }</style><div id="card"></div>',
      { viewport: VIEWPORT }
    )
    const card = capture.nodes.find((node) => node.attrs?.id === 'card')

    expect(card?.style).toMatchObject({ display: 'flex', 'background-color': 'rgb(255, 0, 0)' })
    expect(card?.style?.opacity).toBeUndefined()
  })

  test('captures each mode with the transitions its change starts ended', async () => {
    const engine = await loadHTMLEngine()
    const capture = await engine.layout(
      `<style>
        #box { background: #ff0000; transition: background-color 5s }
        .dark #box { background: #0000ff }
        #fade { opacity: 0.5; animation: in 2s }
        @keyframes in { from { opacity: 0 } }
      </style><div id="box"></div><div id="fade"></div>`,
      { viewport: VIEWPORT, modes: [{ class: 'dark' }] }
    )
    const style = (nodes: HTMLEngineCapture['nodes'], id: string) =>
      nodes.find((node) => node.attrs?.id === id)?.style
    expect(
      [capture, ...capture.modes].map(({ nodes }) => style(nodes, 'box')?.['background-color'])
    ).toEqual(['rgb(255, 0, 0)', 'rgb(0, 0, 255)'])
    expect(style(capture.nodes, 'fade')?.opacity).toBe('0.5')
  })

  test("captures a text field's value, or its placeholder as its ::placeholder styles it", async () => {
    const engine = await loadHTMLEngine()
    const capture = await engine.layout(
      `<style>
        :root { --muted: #0000ff }
        .field { font: 16px/20px sans-serif; color: #ff0000; padding: 4px; border: 0 }
        .field::placeholder { color: var(--muted) }
      </style>
      <input id="empty" class="field" placeholder="Email">
      <input id="filled" class="field" value="sam@example.com">
      <input id="secret" class="field" type="password" value="abc">
      <textarea id="message" class="field" rows="3" placeholder="Message"></textarea>`,
      { viewport: VIEWPORT, references: true }
    )
    const { nodes } = capture
    const field = (id: string) => {
      const index = nodes.findIndex((node) => node.attrs?.id === id)
      const block = nodes.find((node) => node.parent === index)
      const text = nodes.find((node) => node.parent === nodes.indexOf(block ?? nodes[0]))
      return { block, text: text?.text }
    }
    const empty = field('empty')
    expect(empty).toMatchObject({ block: { tag: '::placeholder' }, text: 'Email' })
    expect(empty.block?.style?.color).toBe('rgb(0, 0, 255)')
    expect(empty.block?.style?.display).toBe('block')
    expect(empty.block?.references?.color).toBe('var(--muted)')
    const filled = field('filled')
    expect(filled).toMatchObject({ block: { tag: '::value' }, text: 'sam@example.com' })
    // The value is in the field's own text style, without its box.
    expect(filled.block?.style?.color).toBe('rgb(255, 0, 0)')
    expect(filled.block?.style?.['padding-top']).toBeUndefined()
    expect(field('secret').text).toBe('•••')
    expect(field('message')).toMatchObject({ block: { tag: '::placeholder' }, text: 'Message' })
  })

  test('applies the stylesheets and images the host fetches', async () => {
    const engine = await loadHTMLEngine()
    // The engine sets no line without a font, inline images included.
    engine.addFont(await Bun.file(join(FIXTURES, 'fonts', 'InterVariable-Latin.ttf')).bytes())
    engine.setGenericFamily('sans-serif', ['Inter Variable'])
    const requested: string[] = []
    const capture = await engine.layout(
      '<link rel="stylesheet" href="site.css"><img id="photo" src="photo.png"><div id="box"></div>',
      {
        baseURL: 'https://example.com/page/',
        viewport: VIEWPORT,
        fetch: async (url) => {
          requested.push(url)
          if (url.endsWith('site.css')) {
            return {
              url,
              bytes: new TextEncoder().encode('#box { width: 120px; height: 40px }')
            }
          }
          if (url.endsWith('photo.png')) return { url, bytes: pngHeader(640, 480) }
          return null
        }
      }
    )

    expect(requested.toSorted()).toEqual([
      'https://example.com/page/photo.png',
      'https://example.com/page/site.css'
    ])
    expect(boxOf(capture, 'box').slice(2)).toEqual([120, 40])
    expect(boxOf(capture, 'photo').slice(2)).toEqual([640, 480])
    // Laid out from an SVG stand-in, but reported as what the page loaded.
    expect(capture.nodes.find((node) => node.attrs?.id === 'photo')?.image).toBe('raster 640x480')
  })

  test('goes on without a request that never settles', async () => {
    const engine = await loadHTMLEngine()
    let aborted = false
    const capture = await engine.layout(
      '<link rel="stylesheet" href="slow.css"><div id="box" style="height:10px"></div>',
      {
        baseURL: 'https://example.com/',
        viewport: VIEWPORT,
        requestTimeoutMs: 20,
        fetch: (_url, signal) =>
          new Promise(() => {
            signal.addEventListener('abort', () => {
              aborted = true
            })
          })
      }
    )

    expect(aborted).toBe(true)
    expect(boxOf(capture, 'box')[3]).toBe(10)
  })

  test('fails only the resource whose fetch throws before it returns', async () => {
    const engine = await loadHTMLEngine()
    const capture = await engine.layout(
      '<link rel="stylesheet" href="broken.css"><div id="box" style="height:10px"></div>',
      {
        baseURL: 'https://example.com/',
        viewport: VIEWPORT,
        fetch: () => {
          throw new Error('no network')
        }
      }
    )

    expect(boxOf(capture, 'box')[3]).toBe(10)
  })

  test('takes only whole positive viewport sizes', async () => {
    const engine = await loadHTMLEngine()
    for (const viewport of [
      { width: 0, height: 600 },
      { width: 800.5, height: 600 },
      { width: 800, height: -1 }
    ]) {
      await expect(engine.layout('<div></div>', { viewport })).rejects.toThrow(RangeError)
    }
  })

  test('lays out without a resource the host cannot fetch', async () => {
    const engine = await loadHTMLEngine()
    const capture = await engine.layout(
      '<link rel="stylesheet" href="missing.css"><div id="box" style="height:10px"></div>',
      { baseURL: 'https://example.com/', viewport: VIEWPORT, fetch: async () => null }
    )

    expect(boxOf(capture, 'box')[3]).toBe(10)
  })

  test('lays out at once without the resources a document asks for', async () => {
    const engine = await createHTMLEngine()
    const capture = engine.layoutSync(
      '<link rel="stylesheet" href="site.css"><style>@import "more.css"; #box { height: 10px }</style><div id="box"></div>',
      { baseURL: 'https://example.com/', viewport: VIEWPORT }
    )

    expect(boxOf(capture, 'box')[3]).toBe(10)
  })

  test('lays out at once only while no layout waits for its requests', async () => {
    const engine = await createHTMLEngine()
    const { promise: answered, resolve: answer } = Promise.withResolvers<null>()
    const { promise: asked, resolve: ask } = Promise.withResolvers<undefined>()
    const waiting = engine.layout(
      '<link rel="stylesheet" href="slow.css"><div id="box" style="height:10px"></div>',
      {
        baseURL: 'https://example.com/',
        viewport: VIEWPORT,
        fetch: () => {
          ask(undefined)
          return answered
        }
      }
    )
    // The module's one open document is the waiting layout's, so a layout at once would replace it.
    await asked
    expect(() => engine.layoutSync('<div></div>', { viewport: VIEWPORT })).toThrow(
      'laying out another document'
    )
    // An engine of its own lays out meanwhile.
    const own = await createHTMLEngine()
    expect(
      boxOf(
        own.layoutSync('<div id="box" style="height:4px"></div>', { viewport: VIEWPORT }),
        'box'
      )[3]
    ).toBe(4)
    answer(null)
    expect(boxOf(await waiting, 'box')[3]).toBe(10)
    expect(
      boxOf(
        engine.layoutSync('<div id="box" style="height:6px"></div>', { viewport: VIEWPORT }),
        'box'
      )[3]
    ).toBe(6)
  })

  test('lays out at once only while nothing a layout calls opens another document', async () => {
    const engine = await createHTMLEngine()
    const nested = () => engine.layoutSync('<div></div>', { viewport: VIEWPORT })
    let reentry: unknown
    const options = {
      viewport: VIEWPORT,
      get rootAttributes() {
        try {
          nested()
        } catch (error) {
          reentry = error
        }
        return { class: 'dark' }
      }
    }
    const layout = engine.layoutSync('<div id="box" style="height:8px"></div>', options)

    expect(reentry).toBeInstanceOf(Error)
    expect(boxOf(layout, 'box')[3]).toBe(8)
    // A layout that threw leaves the engine free for the next.
    expect(() => engine.layoutSync('<div></div>', { viewport: { width: -1, height: 1 } })).toThrow()
    expect(nested().nodes.length).toBeGreaterThan(0)
  })
})

describe('raster image sizes', () => {
  test('reads a PNG header', () => {
    expect(rasterImageSize(pngHeader(640, 480))).toEqual([640, 480])
  })

  test("swaps a JPEG's sides when its Exif orientation turns it a quarter", () => {
    expect(rasterImageSize(jpegHeader(640, 480, 1))).toEqual([640, 480])
    expect(rasterImageSize(jpegHeader(640, 480, 6))).toEqual([480, 640])
    expect(rasterImageSize(jpegHeader(640, 480, 8))).toEqual([480, 640])
  })

  test("keeps a JPEG's Exif orientation through an XMP segment after it", () => {
    const exif = jpegHeader(640, 480, 6)
    const marker = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0')
    const xmp = new Uint8Array(4 + marker.length)
    xmp.set([0xff, 0xe1])
    new DataView(xmp.buffer).setUint16(2, 2 + marker.length)
    xmp.set(marker, 4)
    const bytes = new Uint8Array([...exif.subarray(0, 38), ...xmp, ...exif.subarray(38)])

    expect(rasterImageSize(bytes)).toEqual([480, 640])
  })

  test('reads a JPEG frame after fill bytes before its marker', () => {
    const plain = jpegHeader(640, 480, 1)
    const bytes = new Uint8Array([...plain.subarray(0, 38), 0xff, 0xff, ...plain.subarray(38)])

    expect(rasterImageSize(bytes)).toEqual([640, 480])
  })

  test('reads an AVIF size box wherever it sits', () => {
    const header = new TextEncoder().encode('\0\0\0\x18ftypavif\0\0\0\0avifmif1miaf')
    const ispe = new Uint8Array(20)
    const view = new DataView(ispe.buffer)
    view.setUint32(0, 20)
    ispe.set(
      [...'ispe'].map((c) => c.charCodeAt(0)),
      4
    )
    view.setUint32(12, 1920)
    view.setUint32(16, 1080)
    const bytes = new Uint8Array([...header, ...new Uint8Array(8000), ...ispe])

    expect(rasterImageSize(bytes)).toEqual([1920, 1080])
  })

  test('is null for a PNG signature without its IHDR chunk', () => {
    const bytes = pngHeader(640, 480)
    bytes.set([0, 0, 0, 0], 12)
    expect(rasterImageSize(bytes)).toBeNull()
  })

  test('is null for an AVIF cut off inside its size box', () => {
    const bytes = new TextEncoder().encode('\0\0\0\x18ftypavif\0\0\0\0avifmif1miafispe\0\0')
    expect(rasterImageSize(bytes)).toBeNull()
  })

  test('is null for bytes that are not an image it knows', () => {
    expect(rasterImageSize(new TextEncoder().encode('<svg/>'))).toBeNull()
  })
})
