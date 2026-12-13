import { describe, expect, test } from 'bun:test'

import { withOffscreenRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { readIcon, readIconTint } from '@open-pencil/scene-graph/icons'
import { expectDefined } from '@open-pencil/test-support/assert'

import { buildIconData } from '#core/icons/artwork'
import { iconColor, placeIcon, recolorIcon, swapIcon } from '#core/icons/render'

const BLACK = parseColor('#000000')

function insertIcon(graph: SceneGraph, body: string, viewBox = 24, size = 24) {
  const icon = buildIconData({ body, width: viewBox, height: viewBox }, 'test', 'icon', size)
  const page = graph.getPages()[0]
  const frame = placeIcon(graph, page.id, icon, { size, color: BLACK })
  return { page, frame, vectors: graph.getChildren(frame.id) }
}

/** The alpha the icon `frameId` draws at each point, rendered at its own size. */
async function drawnAlphas(
  graph: SceneGraph,
  pageId: string,
  frameId: string,
  ...points: [number, number][]
): Promise<number[]> {
  const ck = await getCanvasKit()
  const alphas = await withOffscreenRenderer(ck, async (renderer) => {
    const png = expectDefined(
      renderNodesToImage(ck, renderer, graph, pageId, [frameId], {
        scale: 1,
        format: 'PNG',
        trimTransparent: false
      })
    )
    const image = expectDefined(ck.MakeImageFromEncoded(png))
    try {
      return points.map(([x, y]) => {
        const pixel = expectDefined(
          image.readPixels(x, y, {
            width: 1,
            height: 1,
            alphaType: ck.AlphaType.Unpremul,
            colorType: ck.ColorType.RGBA_8888,
            colorSpace: ck.ColorSpace.SRGB
          })
        )
        return pixel[3]
      })
    } finally {
      image.delete()
    }
  })
  return expectDefined(alphas, 'offscreen renderer')
}

describe('placeIcon', () => {
  test('leaves out shapes the SVG hides', () => {
    const body = (hidden: string, none: string) =>
      `<g ${hidden}><path d="M2 2h8v8H2z"/></g><path ${none} d="M14 2h8v8h-8z"/><path d="M2 14h8v8H2z"/>`
    expect(insertIcon(new SceneGraph(), body('', '')).vectors).toHaveLength(3)
    expect(
      insertIcon(new SceneGraph(), body('visibility="hidden"', 'display="none"')).vectors
    ).toHaveLength(1)
  })

  test('keeps round stroke caps and joins after a .fig round trip', async () => {
    const graph = new SceneGraph()
    insertIcon(
      graph,
      '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m6 9l6 6l6-6"/>'
    )

    const bytes = await exportFigFile(graph)
    const reopened = await parseFigFile(bytes.buffer as ArrayBuffer)
    const vector = expectDefined(
      [...reopened.nodes.values()].find((node) => node.type === 'VECTOR'),
      'reopened icon vector'
    )

    expect(vector.strokeCap).toBe('ROUND')
    expect(vector.strokeJoin).toBe('ROUND')
    expect(vector.strokes.map(({ cap, join }) => ({ cap, join }))).toEqual([
      { cap: 'ROUND', join: 'ROUND' }
    ])
  })

  test('fills open subpaths of a filled path together with its closed subpaths', async () => {
    const graph = new SceneGraph()
    // An open outer square around a closed, counter-wound inner square: a 24 px ring.
    const { page, frame } = insertIcon(
      graph,
      '<path fill="currentColor" d="M0 0h24v24H0M6 6v12h12V6z"/>'
    )

    expect(await drawnAlphas(graph, page.id, frame.id, [3, 3], [12, 12])).toEqual([255, 0])
  })

  test('paints gradient fills and strokes as gradients, kept out of the icon color', () => {
    const { vectors } = insertIcon(
      new SceneGraph(),
      '<defs><linearGradient id="a"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs>' +
        '<path fill="url(#a)" stroke="url(#a)" stroke-width="2" stroke-linecap="round" d="M2 2h20v20H2z"/>'
    )
    const vector = expectDefined(vectors[0], 'vector')

    expect(vector.fills[0]?.type).toBe('GRADIENT_LINEAR')
    expect(vector.strokes[0]).toMatchObject({ type: 'GRADIENT_LINEAR', weight: 2, cap: 'ROUND' })
    expect(readIconTint(vector)).toEqual([])
  })
})

describe('icon identity', () => {
  /** A two-path icon: one drawn in the icon's color, one in a fixed red. */
  const BODY =
    '<path fill="currentColor" d="M0 0h12v12H0z"/><path fill="#ff0000" d="M12 12h12v12H12z"/>'

  test('records the icon and which paints its color sets, and survives a .fig round trip', async () => {
    const graph = new SceneGraph()
    const { frame, vectors } = insertIcon(graph, BODY)
    expect(readIcon(frame)).toMatchObject({ name: 'test:icon' })
    expect(vectors.map(readIconTint)).toEqual([['fill'], []])

    const reopened = await parseFigFile((await exportFigFile(graph)).buffer as ArrayBuffer)
    const icon = [...reopened.nodes.values()].find((node) => readIcon(node))
    expect(icon && readIcon(icon)).toMatchObject({ name: 'test:icon' })
  })

  test("recolors only the paths drawn in the icon's color", () => {
    const graph = new SceneGraph()
    const { frame } = insertIcon(graph, BODY)
    const blue = parseColor('#0000ff')
    recolorIcon(graph, frame.id, blue)
    const [tinted, fixed] = graph.getChildren(frame.id)
    expect(tinted?.fills[0]?.color).toEqual(blue)
    expect(fixed?.fills[0]?.color).toEqual(parseColor('#ff0000'))
    expect(iconColor(graph, frame)).toEqual(blue)
  })

  test("holds a translucent color's alpha in its tinted paints' opacity, beside their own", () => {
    const graph = new SceneGraph()
    const body = `<path fill="currentColor" fill-opacity="0.5" d="M0 0h12v12H0z"/>${BODY}`
    const icon = buildIconData({ body, width: 24, height: 24 }, 'test', 'icon', 24)
    const red = parseColor('#ff000066')
    const frame = placeIcon(graph, graph.getPages()[0].id, icon, { size: 24, color: red })
    const paints = () => graph.getChildren(frame.id).map((path) => path.fills[0])
    expect(paints().map((fill) => [fill?.color.a, fill?.opacity])).toEqual([
      [1, 0.5 * red.a],
      [1, red.a],
      [1, 1]
    ])
    expect(iconColor(graph, frame)).toEqual(red)

    // Through no alpha and back, each path keeps the opacity it has of its own.
    const blue = parseColor('#0000ff')
    recolorIcon(graph, frame.id, { ...blue, a: 0 })
    recolorIcon(graph, frame.id, blue)
    recolorIcon(graph, frame.id, blue)
    expect(paints().map((fill) => fill?.opacity)).toEqual([0.5, 1, 1])
    expect(iconColor(graph, frame)).toEqual(blue)
  })

  test('draws in a translucent color at its alpha', async () => {
    const graph = new SceneGraph()
    const { page, frame } = insertIcon(graph, '<path fill="currentColor" d="M0 0h24v24H0z"/>')
    recolorIcon(graph, frame.id, parseColor('#00000066'))
    expect(await drawnAlphas(graph, page.id, frame.id, [12, 12])).toEqual([0x66])
  })

  test('swaps the glyph, keeping the frame, its size, and its color', () => {
    const graph = new SceneGraph()
    const { frame } = insertIcon(graph, BODY, 24, 32)
    const green = parseColor('#00ff00')
    recolorIcon(graph, frame.id, green)
    const other = buildIconData(
      { body: '<path fill="currentColor" d="M0 0h24v24H0z"/>', width: 24, height: 24 },
      'test',
      'square',
      32
    )
    swapIcon(graph, frame.id, other)

    const swapped = expectDefined(graph.getNode(frame.id), 'swapped icon')
    expect(readIcon(swapped)).toMatchObject({ name: 'test:square' })
    expect([swapped.width, swapped.height]).toEqual([32, 32])
    const paths = graph.getChildren(frame.id)
    expect(paths).toHaveLength(1)
    expect(paths[0]?.fills[0]?.color).toEqual(green)
  })

  test('leaves artwork without a name in a set unnamed', () => {
    const graph = new SceneGraph()
    const icon = buildIconData({ body: BODY, width: 24, height: 24 }, 'svg', 'custom', 24)
    const frame = placeIcon(graph, graph.getPages()[0].id, icon, {
      size: 24,
      color: BLACK,
      identity: false
    })
    expect(readIcon(frame)).toBeNull()
  })
})
