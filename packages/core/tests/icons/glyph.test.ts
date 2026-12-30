import { describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { isIconModified, readIcon, readIconTint, withIcon } from '@open-pencil/scene-graph/icons'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'
import { expectDefined } from '@open-pencil/test-support/assert'

import { buildIconData } from '#core/icons/artwork'
import { detachIcon, iconColor, placeIcon, recolorIcon, swapIcon } from '#core/icons/render'

const BLACK = parseColor('#000000')
const OUTLINE = '<path fill="none" stroke="currentColor" stroke-width="2" d="M4 4h16v16H4z"/>'
const LOGO = '<path fill="#e11d48" d="M2 2h20v20H2z"/><path fill="currentColor" d="M8 8h8v8H8z"/>'

function placed(body: string, size = 24) {
  const graph = new SceneGraph()
  const icon = buildIconData({ body, width: 24, height: 24 }, 'test', 'icon', size)
  const frame = placeIcon(graph, graph.getPages()[0].id, icon, { size, color: BLACK })
  const modified = () => isIconModified(graph, graph.getNode(frame.id) ?? frame)
  return { graph, frame, modified }
}

/** Resizes the icon as the canvas handles do, its paths following their constraints. */
function resize(graph: SceneGraph, id: string, width: number, height: number) {
  const node = graph.getNode(id)
  if (!node) throw new Error('Expected the icon')
  // Nodes change in place, so the size before is copied out.
  const before = { width: node.width, height: node.height }
  const originals = collectResizeDescendants(graph, id)
  graph.updateNode(id, { width, height })
  if (!originals) return
  const changes = computeConstrainedResizeChanges(graph, id, before, { width, height }, originals)
  for (const [childId, change] of changes) graph.updateNode(childId, change)
}

describe('icon glyphs', () => {
  test('a placed icon is as placed after saving and loading the document', async () => {
    // Lucide's save icon, whose curves land near rounding boundaries once stored as floats.
    const SAVE =
      '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7M7 3v4a1 1 0 0 0 1 1h7"/></g>'
    for (const [body, size] of [
      [OUTLINE, 24],
      [LOGO, 24],
      [SAVE, 16]
    ] as const) {
      const { graph, frame } = placed(body, size)
      const loaded = await parseFigFile((await exportFigFile(graph)).slice().buffer)
      const icon = [...loaded.getAllNodes()].find(
        (node) => readIcon(node)?.name === readIcon(frame)?.name
      )
      if (!icon) throw new Error('Expected the icon to load')
      // An icon without a glyph also reads as unedited, so the glyph itself has to survive.
      expect(readIcon(icon)?.glyph).toBe(readIcon(frame)?.glyph ?? 'missing')
      expect(isIconModified(loaded, icon)).toBe(false)
    }
  })

  test('a placed icon is as placed, and stays so when recolored or resized, unevenly too', () => {
    const { graph, frame, modified } = placed(OUTLINE)
    expect(readIcon(graph.getNode(frame.id) ?? frame)?.glyph).toMatch(/^[0-9a-f]{8}$/)
    expect(modified()).toBe(false)

    recolorIcon(graph, frame.id, parseColor('#4f46e5'))
    resize(graph, frame.id, 37, 37)
    expect(modified()).toBe(false)
    resize(graph, frame.id, 40, 20)
    expect(modified()).toBe(false)
  })

  test('a translucent icon is as placed after recoloring at another alpha, saving, and loading', async () => {
    const graph = new SceneGraph()
    const icon = buildIconData({ body: OUTLINE, width: 24, height: 24 }, 'test', 'icon', 24)
    const color = parseColor('#4f46e566')
    const frame = placeIcon(graph, graph.getPages()[0].id, icon, { size: 24, color })
    const modified = () => isIconModified(graph, graph.getNode(frame.id) ?? frame)
    expect(modified()).toBe(false)

    recolorIcon(graph, frame.id, parseColor('#e11d48cc'))
    expect(modified()).toBe(false)
    const loaded = await parseFigFile((await exportFigFile(graph)).slice().buffer)
    const reopened = [...loaded.getAllNodes()].find((node) => readIcon(node))
    if (!reopened) throw new Error('Expected the icon to load')
    expect(iconColor(loaded, reopened)?.a).toBeCloseTo(0xcc / 255, 6)
    expect(isIconModified(loaded, reopened)).toBe(false)
  })

  test('resizing scales the glyph with its frame', () => {
    const { graph, frame } = placed(OUTLINE)
    resize(graph, frame.id, 48, 48)
    // The outline's 16px square at 4, 4 doubles with the frame.
    expect(graph.getChildren(frame.id)[0]).toMatchObject({ x: 8, y: 8, width: 32, height: 32 })
  })

  test('a flat path, such as a minus sign, scales with its icon when resized or swapped', () => {
    const MINUS = '<path fill="none" stroke="currentColor" stroke-width="2" d="M5 12h14"/>'
    const { graph, frame } = placed(MINUS)
    const line = () => {
      const path = graph.getChildren(frame.id)[0]
      const ends = path?.vectorNetwork?.vertices.map((vertex) => (path.x ?? 0) + vertex.x)
      return { height: path?.height, ends }
    }
    expect(line()).toEqual({ height: 0, ends: [5, 19] })

    resize(graph, frame.id, 48, 48)
    expect(line()).toEqual({ height: 0, ends: [10, 38] })

    swapIcon(
      graph,
      frame.id,
      buildIconData({ body: MINUS, width: 24, height: 24 }, 'test', 'minus', 24)
    )
    expect(line()).toEqual({ height: 0, ends: [10, 38] })
  })

  test('moving a point, adding a path, or changing a color of its own is an edit', () => {
    const point = placed(OUTLINE)
    const path = point.graph.getChildren(point.frame.id)[0]
    const network = path?.vectorNetwork
    if (!path || !network) throw new Error('Expected a path')
    point.graph.updateNode(path.id, {
      vectorNetwork: {
        ...network,
        vertices: network.vertices.map((vertex, index) =>
          index === 0 ? { ...vertex, x: vertex.x + 3 } : vertex
        )
      }
    })
    expect(point.modified()).toBe(true)

    const added = placed(OUTLINE)
    added.graph.createNode('RECTANGLE', added.frame.id, { width: 4, height: 4 })
    expect(added.modified()).toBe(true)

    const logo = placed(LOGO)
    const own = logo.graph
      .getChildren(logo.frame.id)
      .find((child) => readIconTint(child).length === 0)
    if (!own) throw new Error('Expected a path with its own color')
    logo.graph.updateNode(own.id, {
      fills: own.fills.map((fill) => ({ ...fill, color: parseColor('#16a34a') }))
    })
    expect(logo.modified()).toBe(true)
  })

  test('a swap draws a fresh glyph, so an edited icon is as placed again', () => {
    const { graph, frame, modified } = placed(OUTLINE)
    graph.createNode('RECTANGLE', frame.id, { width: 4, height: 4 })
    swapIcon(
      graph,
      frame.id,
      buildIconData({ body: OUTLINE, width: 24, height: 24 }, 'test', 'other', 24)
    )
    expect(modified()).toBe(false)
  })

  test('an icon swapped in a main component reaches its instances as placed', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, { name: 'Button' })
    const icon = (name: string) =>
      buildIconData(
        { body: name === 'icon' ? OUTLINE : LOGO, width: 24, height: 24 },
        'test',
        name,
        24
      )
    const frame = placeIcon(graph, component.id, icon('icon'), { size: 24, color: BLACK })
    const instance = graph.createInstance(component.id, page)
    if (!instance) throw new Error('Expected an instance')

    swapIcon(graph, frame.id, icon('other'))
    graph.syncInstances(component.id)

    const copy = graph.getChildren(instance.id)[0]
    expect(readIcon(copy)?.name).toBe('test:other')
    // The copy's mark describes the paths it now draws, so it exports as the icon by name.
    expect(isIconModified(graph, copy)).toBe(false)
  })

  test("an instance recolored at its own alpha keeps it when its component's icon is recolored", () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, { name: 'Button' })
    const icon = buildIconData({ body: OUTLINE, width: 24, height: 24 }, 'test', 'icon', 24)
    const frame = placeIcon(graph, component.id, icon, { size: 24, color: BLACK })
    const instance = graph.createInstance(component.id, page)
    if (!instance) throw new Error('Expected an instance')
    const copy = () => expectDefined(graph.getChildren(instance.id)[0])

    const own = parseColor('#4f46e5cc')
    recolorIcon(graph, copy().id, own)
    for (const glyph of graph.getChildren(copy().id))
      recordInstanceOverride(graph, glyph.id, ['strokes'])
    recolorIcon(graph, frame.id, parseColor('#e11d4866'))
    graph.syncInstances(component.id)

    expect(iconColor(graph, copy())).toEqual(own)
    expect(isIconModified(graph, copy())).toBe(false)
  })

  test("fading one path's tinted paint is an edit, unlike recoloring the icon at another alpha", () => {
    const body =
      '<path fill="currentColor" d="M0 0h12v12H0z"/><path fill="currentColor" d="M12 12h12v12H12z"/>'
    const { graph, frame, modified } = placed(body)
    recolorIcon(graph, frame.id, parseColor('#4f46e580'))
    expect(modified()).toBe(false)
    const [first] = graph.getChildren(frame.id)
    for (const opacity of [0.1, 0]) {
      graph.updateNode(first.id, { fills: first.fills.map((fill) => ({ ...fill, opacity })) })
      expect(modified()).toBe(true)
    }
  })

  test('showing a tinted paint drawn at no opacity of its own is an edit', () => {
    const body =
      '<path fill="currentColor" fill-opacity="0" stroke="currentColor" d="M4 4h16v16H4z"/>'
    const { graph, frame, modified } = placed(body)
    recolorIcon(graph, frame.id, parseColor('#4f46e500'))
    expect(modified()).toBe(false)
    const [path] = graph.getChildren(frame.id)
    graph.updateNode(path.id, { fills: path.fills.map((fill) => ({ ...fill, opacity: 0.5 })) })
    expect(modified()).toBe(true)
  })

  test('rotating or fading a path is an edit', () => {
    for (const change of [{ rotation: 15 }, { opacity: 0.5 }]) {
      const { graph, frame, modified } = placed(OUTLINE)
      const path = graph.getChildren(frame.id)[0]
      if (!path) throw new Error('Expected a path')
      graph.updateNode(path.id, change)
      expect(modified()).toBe(true)
    }
  })

  test('a swap into an unevenly resized icon centers the glyph at its shorter side', () => {
    const { graph, frame, modified } = placed(OUTLINE)
    resize(graph, frame.id, 40, 20)
    swapIcon(
      graph,
      frame.id,
      buildIconData({ body: OUTLINE, width: 24, height: 24 }, 'test', 'other', 20)
    )

    // Built at 20, the outline's square spans 3.33 to 16.67 (paths keep two decimals), then
    // moves 10 right to the middle of the frame, as SVG fits a square view box.
    const path = graph.getChildren(frame.id)[0]
    expect(path?.x).toBeCloseTo(10 + 10 / 3, 1)
    expect(path?.y).toBeCloseTo(10 / 3, 1)
    expect(path?.width).toBeCloseTo(40 / 3, 1)
    expect(path?.height).toBeCloseTo(40 / 3, 1)
    expect(modified()).toBe(false)
  })

  test('an icon placed before glyphs were recorded counts as unedited', () => {
    const { graph, frame, modified } = placed(OUTLINE)
    const node = graph.getNode(frame.id) ?? frame
    const icon = readIcon(node)
    if (!icon) throw new Error('Expected an icon')
    graph.updateNode(frame.id, { pluginData: withIcon(node, { name: icon.name }) })
    graph.createNode('RECTANGLE', frame.id, { width: 4, height: 4 })
    expect(modified()).toBe(false)
  })

  test('detaching leaves the paths as drawn, with no icon or tint left', () => {
    const { graph, frame } = placed(OUTLINE)
    const before = graph.getChildren(frame.id).map((path) => path.vectorNetwork)
    detachIcon(graph, frame.id)

    expect(readIcon(graph.getNode(frame.id) ?? frame)).toBeNull()
    const paths = graph.getChildren(frame.id)
    expect(paths.map((path) => readIconTint(path))).toEqual([[]])
    expect(paths.map((path) => path.vectorNetwork)).toEqual(before)
  })
})
