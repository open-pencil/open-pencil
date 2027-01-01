import { renderNodesToHTML } from '@open-pencil/core/io/formats/html'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { SceneGraph, type NodeType, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'

import { expect, test } from '../fixtures'

type Fields = Partial<SceneNode>
type Layer = [name: string, fields: Fields, children?: Layer[], type?: NodeType]

const box = (width: number, height: number): Fields => ({
  width,
  height,
  fills: [colorToFill('#3366cc')]
})
const BORDER: Stroke = {
  ...colorToFill('#000000'),
  type: 'SOLID',
  weight: 6,
  align: 'INSIDE'
}
/** A frame of older Figma auto layout, which may be smaller than its padding. */
const NARROW: Fields = { ...box(8, 40), layoutMode: 'HORIZONTAL', shrinksPastPadding: true }
const COLUMN: Fields = { layoutMode: 'VERTICAL', itemSpacing: 8 }
const HUG: Fields = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' }
const cell = (column: number): Fields => ({
  gridPosition: { column, row: 1, columnSpan: 1, rowSpan: 1 }
})

/** Frames whose layers the page once drew elsewhere than the canvas, by what each one covers. */
const SCENES: Record<string, Layer> = {
  'mirrored and turned layers': [
    'Frame',
    { width: 300, height: 200 },
    [
      ['Turned', { ...box(80, 20), x: 40, y: 60, rotation: 30 }],
      ['Mirrored', { ...box(80, 20), x: 150, y: 60, rotation: 30, flipX: true }],
      [
        'Mirrored frame',
        { width: 100, height: 40, x: 20, y: 140, flipY: true },
        [['Inside', box(20, 10)]],
        'FRAME'
      ],
      ['Line', { width: 60, height: 0, x: 200, y: 120, rotation: 90, flipX: true }, [], 'LINE']
    ]
  ],
  'layers in a frame with a border': [
    'Bordered',
    { ...box(200, 100), strokes: [BORDER] },
    [
      ['Start', { ...box(40, 20), x: 10, y: 10 }],
      ['End', { ...box(40, 20), x: 150, y: 70, horizontalConstraint: 'MAX' }]
    ]
  ],
  'turned layers in auto layout': [
    'Row',
    { width: 300, height: 120, layoutMode: 'HORIZONTAL', itemSpacing: 8 },
    [
      ['Quarter', { ...box(60, 20), rotation: 90 }],
      ['Oblique', { ...box(60, 20), rotation: 45 }],
      ['After', box(30, 30)]
    ]
  ],
  'layers aligned in grid cells': [
    'Grid',
    {
      width: 300,
      height: 100,
      layoutMode: 'GRID',
      gridTemplateColumns: [
        { sizing: 'FR', value: 1 },
        { sizing: 'FR', value: 1 },
        { sizing: 'FR', value: 1 }
      ],
      gridTemplateRows: [{ sizing: 'FR', value: 1 }]
    },
    [
      [
        'Centre',
        {
          ...box(40, 20),
          ...cell(1),
          gridChildHorizontalAlign: 'CENTER',
          gridChildVerticalAlign: 'CENTER'
        }
      ],
      [
        'End',
        {
          ...box(40, 20),
          ...cell(2),
          gridChildHorizontalAlign: 'MAX',
          gridChildVerticalAlign: 'MAX'
        }
      ],
      ['Hugging', { ...COLUMN, ...HUG, ...cell(3) }, [['Inside', box(30, 10)]], 'FRAME']
    ]
  ],
  'a filling row that overflows in a hugging column': [
    'Column',
    { ...COLUMN, ...HUG },
    [
      [
        'Cards',
        {
          width: 200,
          height: 40,
          layoutMode: 'HORIZONTAL',
          itemSpacing: 8,
          layoutAlignSelf: 'STRETCH'
        },
        [
          ['Card 1', box(150, 40)],
          ['Card 2', box(150, 40)]
        ],
        'FRAME'
      ],
      ['Footer', { ...box(120, 20) }]
    ]
  ],
  'frames smaller than their padding': [
    'Row',
    { width: 100, height: 40, layoutMode: 'HORIZONTAL', itemSpacing: 2, primaryAxisAlign: 'MAX' },
    [
      ['Before', box(40, 20)],
      [
        'Centred',
        { ...NARROW, primaryAxisAlign: 'CENTER', paddingLeft: 10, paddingRight: 10 },
        [['Inside', box(4, 4)]]
      ],
      [
        'At the end',
        { ...NARROW, primaryAxisAlign: 'MAX', paddingLeft: 10, paddingRight: 4 },
        [['Inside', box(4, 4)]]
      ],
      [
        'From the start',
        { ...NARROW, layoutMode: 'VERTICAL', paddingLeft: 2, paddingTop: 4, paddingBottom: 46 },
        [['Inside', box(4, 4)]]
      ]
    ]
  ]
}

function build(
  graph: SceneGraph,
  parentId: string,
  [name, fields, children, type]: Layer
): SceneNode {
  const layer = graph.createNode(type ?? (children ? 'FRAME' : 'RECTANGLE'), parentId, {
    name,
    ...fields
  })
  for (const child of children ?? []) build(graph, layer.id, child)
  return layer
}

/** Each layer of `frame`, itself first, with its box on the canvas from the frame's corner. */
function canvasBoxes(graph: SceneGraph, frame: SceneNode) {
  const origin = getAxisAlignedWorldBounds(frame, graph)
  const layersFrom = (node: SceneNode): SceneNode[] => [
    node,
    ...graph.getChildren(node.id).flatMap(layersFrom)
  ]
  return layersFrom(frame).map((node) => {
    const { x, y, width, height } = getAxisAlignedWorldBounds(node, graph)
    return { id: node.id, name: node.name, box: [x - origin.x, y - origin.y, width, height] }
  })
}

/** How far, in pixels, a layer may be drawn from its place: browsers lay boxes out in 64ths. */
const TOLERANCE = 0.1

for (const [name, scene] of Object.entries(SCENES)) {
  test(`an exported page places ${name} as the canvas does`, async ({ page }) => {
    const graph = new SceneGraph()
    const frame = build(graph, graph.getPages()[0].id, scene)
    computeAllLayouts(graph)
    const { html } = await renderNodesToHTML(graph, [frame.id], { html: 'standalone' })
    await page.setContent(html)

    const layers = canvasBoxes(graph, frame)
    const drawn = await page.evaluate(
      (ids) => {
        const rects = ids.map((id) =>
          document.querySelector(`[data-open-pencil-node-id="${id}"]`)?.getBoundingClientRect()
        )
        const left = rects[0]?.x ?? 0
        const top = rects[0]?.y ?? 0
        return rects.map((rect) => rect && [rect.x - left, rect.y - top, rect.width, rect.height])
      },
      layers.map(({ id }) => id)
    )
    const misplaced = layers.flatMap(({ name: layer, box: expected }, index) => {
      const actual = drawn[index]
      const placed = actual?.every((value, at) => Math.abs(value - expected[at]) < TOLERANCE)
      return placed ? [] : [{ layer, expected, actual }]
    })
    expect(misplaced).toEqual([])
  })
}

test('layers exported from inside auto layout keep their size and place on the stage', async ({
  page
}) => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const column = build(graph, pageId, [
    'Column',
    { ...COLUMN, ...HUG },
    [
      ['Filling', { ...box(100, 20), layoutMode: 'HORIZONTAL', layoutAlignSelf: 'STRETCH' }],
      ['Turned', { ...box(60, 20), rotation: 90 }]
    ]
  ])
  const fixed = build(graph, pageId, [
    'Fixed column',
    { ...COLUMN, width: 120, height: 60, y: 100 },
    [['Stretched', { ...box(40, 20), layoutAlignSelf: 'STRETCH' }]]
  ])
  const frame = build(graph, pageId, [
    'Frame',
    { width: 140, height: 40, x: 150, y: 100 },
    [['Pinned', { ...box(120, 20), x: 10, horizontalConstraint: 'STRETCH' }]]
  ])
  const wide = build(graph, pageId, ['Wide', { ...box(300, 40), y: 200 }])
  computeAllLayouts(graph)
  const ids = [...column.childIds, ...fixed.childIds, ...frame.childIds, wide.id]
  const { html } = await renderNodesToHTML(graph, ids, { html: 'standalone' })
  await page.setContent(html)

  const sizes = await page.evaluate(
    (layers) =>
      layers.map((id) => {
        const element = document.querySelector<HTMLElement>(`[data-open-pencil-node-id="${id}"]`)
        const { marginLeft = '', marginTop = '' } = element ? getComputedStyle(element) : {}
        return [element?.offsetWidth, marginLeft, marginTop]
      }),
    ids
  )
  expect(sizes).toEqual([
    [100, '0px', '0px'],
    [60, '0px', '0px'],
    [120, '0px', '0px'],
    [120, '0px', '0px'],
    [300, '0px', '0px']
  ])
})
