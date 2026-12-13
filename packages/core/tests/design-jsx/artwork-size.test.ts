import { describe, expect, test } from 'bun:test'

import { designJSXRenderer } from '@open-pencil/core/design-jsx'
import { sceneNodeToJSX } from '@open-pencil/design-jsx'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { fetchStub } from '@open-pencil/test-support/fetch'

import { createIconifyAPIClient } from '#core/icons/api'
import { buildIconData } from '#core/icons/artwork'
import { createIconifyProvider } from '#core/icons/provider'
import { swapIcon } from '#core/icons/render'

/** One icon whose stroked square spans 2 to 22 of its 24-unit box. */
const SET = {
  prefix: 'test',
  width: 24,
  height: 24,
  icons: {
    square: {
      body: '<path fill="none" stroke="currentColor" stroke-width="2" d="M2 2h20v20H2z"/>'
    }
  }
}

const { renderJSX } = designJSXRenderer(
  createIconifyProvider(
    createIconifyAPIClient(
      fetchStub(async () => Response.json(SET)),
      'https://icons.test'
    )
  )
)

/** The same square as inline SVG. */
function svg(attributes: string): string {
  return `<svg viewBox="0 0 24 24" ${attributes}><path d="M2 2h20v20H2z" fill="none" stroke="#222222" strokeWidth={2} /></svg>`
}

/** The frame's size, and its one path's box and stroke weight, after `edit` if one is given. */
async function drawn(jsx: string, edit?: (graph: SceneGraph, frameId: string) => void) {
  const graph = new SceneGraph()
  const [root] = await renderJSX(graph, jsx)
  edit?.(graph, root.id)
  const frame = expectDefined(graph.getNode(root.id), 'frame')
  const path = expectDefined(graph.getChildren(frame.id)[0], 'path')
  return {
    frame: [frame.width, frame.height],
    path: [path.x, path.y, path.width, path.height].map((value) => Math.round(value * 100) / 100),
    stroke: path.strokes[0]?.weight
  }
}

describe('inline SVG size', () => {
  test('width and height scale the artwork as w and h do', async () => {
    const aliased = await drawn(svg('width={48} height={48}'))
    expect(aliased).toEqual({ frame: [48, 48], path: [4, 4, 40, 40], stroke: 4 })
    expect(aliased).toEqual(await drawn(svg('w={48} h={48}')))
  })

  test('one side set by either name makes a square of it', async () => {
    const aliased = await drawn(svg('width={48}'))
    expect(aliased).toEqual({ frame: [48, 48], path: [4, 4, 40, 40], stroke: 4 })
    expect(aliased).toEqual(await drawn(svg('w={48}')))
  })

  test('width and height win over size, as w and h do', async () => {
    expect(await drawn(svg('width={12} height={12} size={48}'))).toEqual({
      frame: [12, 12],
      path: [1, 1, 10, 10],
      stroke: 1
    })
  })

  test('width and height written as SVG markup writes them count as pixels', async () => {
    const markup = await drawn(svg('width="48" height="48px"'))
    expect(markup).toEqual({ frame: [48, 48], path: [4, 4, 40, 40], stroke: 4 })
  })

  test('a side set to 0 draws nothing in a frame of that size', async () => {
    expect(await drawn(svg('width="0" height="24"'))).toEqual({
      frame: [0, 24],
      path: [0, 12, 0, 0],
      stroke: 0
    })
  })

  test('a width that depends on what holds the layer leaves the default size', async () => {
    expect(await drawn(svg('width="100%" height="2em"'))).toEqual({
      frame: [24, 24],
      path: [2, 2, 20, 20],
      stroke: 2
    })
  })
})

describe('<Icon> size', () => {
  test('a share of the parent sizes the icon as the pixels it gives would', async () => {
    const icon = async (w: string) => {
      const graph = new SceneGraph()
      const [root] = await renderJSX(
        graph,
        `<Frame w={400} h={300}><Icon name="test:square" w=${w} h={24} /></Frame>`
      )
      const layer = expectDefined(graph.getChildren(root.id)[0], 'icon')
      const path = expectDefined(graph.getChildren(layer.id)[0], 'path')
      return { layer, path: [path.x, path.y, path.width, path.height] }
    }
    const shared = await icon('"50%"')
    expect([shared.layer.width, shared.layer.height]).toEqual([200, 24])
    expect(shared.layer.relativeWidth).toEqual({ percent: 50, basis: 'PARENT' })
    expect(shared.path).toEqual((await icon('{200}')).path)
  })

  test('a share follows the first size name set and only valid coordinates', async () => {
    const graph = new SceneGraph()
    const [root] = await renderJSX(
      graph,
      `<Frame flex="row" w={400} h={300} p={100}>
        <Icon name="test:square" w={100} width="50%" h={24} />
        <Icon name="test:square" w="50%" h={24} x="invalid" />
      </Frame>`
    )
    const [first, second] = graph.getChildren(root.id)
    expect(first.width).toBe(100)
    expect(first.relativeWidth).toBeNull()
    expect(second.width).toBe(100)
    const path = expectDefined(graph.getChildren(second.id)[0], 'path')
    expect(path.width).toBe(path.height)
  })

  test('size draws the icon at that size', async () => {
    expect(await drawn('<Icon name="test:square" size={48} />')).toEqual({
      frame: [48, 48],
      path: [4, 4, 40, 40],
      stroke: 4
    })
  })

  test('w and h scale the icon, under either of their names', async () => {
    const sized = await drawn('<Icon name="test:square" w={12} h={12} />')
    expect(sized).toEqual({ frame: [12, 12], path: [1, 1, 10, 10], stroke: 1 })
    expect(sized).toEqual(await drawn('<Icon name="test:square" width={12} height={12} />'))
  })

  test('one side makes a square of it', async () => {
    expect(await drawn('<Icon name="test:square" w={48} />')).toEqual({
      frame: [48, 48],
      path: [4, 4, 40, 40],
      stroke: 4
    })
  })

  test('a side set to 0 draws nothing in a frame of that size', async () => {
    expect(await drawn('<Icon name="test:square" w={0} h={24} />')).toEqual({
      frame: [0, 24],
      path: [0, 12, 0, 0],
      stroke: 0
    })
  })

  test('fits the smaller side of a box that is not square, centered in the other', async () => {
    expect(await drawn('<Icon name="test:square" w={48} h={24} />')).toEqual({
      frame: [48, 24],
      path: [14, 2, 20, 20],
      stroke: 2
    })
    expect(await drawn('<Icon name="test:square" w={24} h={48} />')).toEqual({
      frame: [24, 48],
      path: [2, 14, 20, 20],
      stroke: 2
    })
  })

  test('a swap keeps the glyph as rendered in a box that is not square', async () => {
    const jsx = '<Icon name="test:square" w={48} h={24} />'
    const square = { ...SET.icons.square, width: 24, height: 24 }
    const swapped = await drawn(jsx, (graph, frameId) =>
      swapIcon(graph, frameId, buildIconData(square, 'test', 'square', 24))
    )
    expect(swapped).toEqual(await drawn(jsx))
  })
})

describe('an icon sized by a share of its parent', () => {
  test.each([100, 0])(
    'fits the box the parent gives once the icon arrives, from %p wide',
    async (width) => {
      const graph = new SceneGraph()
      const box = graph.createNode('FRAME', expectDefined(graph.getPages()[0], 'page').id, {
        width,
        height: 100
      })
      const icons = createIconifyProvider(
        createIconifyAPIClient(
          fetchStub(async () => Response.json(SET)),
          'https://icons.test'
        )
      )
      // The parent widens while the icon loads.
      const widening = designJSXRenderer({
        ...icons,
        icons: async (...args) => {
          graph.updateNode(box.id, { width: 200 })
          return icons.icons(...args)
        }
      })
      const [icon] = await widening.renderJSX(graph, '<Icon name="test:square" w="50%" h={50} />', {
        parentId: box.id
      })
      const frame = expectDefined(graph.getNode(icon.id), 'icon')
      const path = expectDefined(graph.getChildren(frame.id)[0], 'path')
      expect([frame.width, frame.height]).toEqual([100, 50])
      expect(frame.relativeWidth).toEqual({ percent: 50, basis: 'PARENT' })
      // The glyph stays square, at the box's shorter side, centered along its longer one.
      expect(path.width).toBeCloseTo(path.height, 1)
      expect(path.width).toBeCloseTo((50 * 20) / 24, 1)
      expect(path.x + path.width / 2).toBeCloseTo(50, 1)
    }
  )
})

describe('icon position', () => {
  /** The rendered card and where each of its children sits. */
  async function placed(jsx: string) {
    const graph = new SceneGraph()
    const [card] = await renderJSX(graph, jsx)
    return { graph, card, children: graph.getChildren(card.id).map(({ x, y }) => [x, y]) }
  }

  test('an icon in a frame without auto layout renders again where it was', async () => {
    const first = await placed(
      '<Frame name="Card" w={200} h={100}><Icon name="test:square" size={24} x={20} y={30} /><Icon name="test:square" size={24} x={150} y={60} /></Frame>'
    )
    expect(first.children).toEqual([
      [20, 30],
      [150, 60]
    ])
    const again = await placed(sceneNodeToJSX(first.card.id, first.graph))
    expect(again.children).toEqual(first.children)
  })
})
