import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { recordInstanceOverride, setLayerOverride } from '@open-pencil/scene-graph/instances'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A Trailing component holding an instance of `nested`, given its own `layer` overrides there,
 * and an instance of Trailing whose copy of it a file records as showing `swappedTo`: a claim
 * names the component, and Figma writes nothing more for what the replaced layer keeps.
 */
function swappedByFile(
  graph: SceneGraph,
  nested: SceneNode,
  swappedTo: SceneNode,
  layer: Partial<SceneNode>
) {
  const pageId = graph.getPages()[0].id
  const trailing = graph.createNode('COMPONENT', pageId, {
    name: 'Trailing',
    width: 49,
    height: 28
  })
  const template = expectDefined(graph.createInstance(nested.id, trailing.id), 'template')
  for (const field of Object.keys(layer)) setLayerOverride(graph, template, field)
  graph.updateNode(template.id, layer)
  graph.syncInstance(template.id)
  const outer = expectDefined(graph.createInstance(trailing.id, pageId, { y: 200 }), 'outer')
  const copyOfTemplate = expectDefined(graph.getChildren(outer.id)[0], 'copy')
  setLayerOverride(graph, copyOfTemplate, 'componentId', swappedTo.id)
  graph.syncInstance(outer.id)
  const copy = expectDefined(graph.getChildren(outer.id)[0], 'swapped copy')
  expect(copy.componentId).toBe(swappedTo.id)
  return copy
}

describe('a nested copy a file records as swapped', () => {
  test('keeps the size the layer it replaced was setByRowAuthor, with its layers scaled to it', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const icon = (name: string, box: Partial<SceneNode>) => {
      const component = graph.createNode('COMPONENT', pageId, { name, width: 24, height: 24 })
      graph.createNode('VECTOR', component.id, {
        name: 'icon',
        ...box,
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE'
      })
      return component
    }
    const arrow = icon('arrow_right', { x: 10, y: 7, width: 5, height: 10 })
    const handle = icon('drag_handle', { x: 4, y: 9, width: 16, height: 6 })
    const copy = swappedByFile(graph, arrow, handle, { width: 20, height: 20 })

    // An edit to the component it shows syncs the copy straight from it.
    graph.syncInstances(handle.id)

    expect([copy.width, copy.height]).toEqual([20, 20])
    const vector = expectDefined(graph.getChildren(copy.id)[0], 'vector')
    const round = (value: number) => Math.round(value * 100) / 100
    expect([vector.x, vector.y, vector.width, vector.height].map(round)).toEqual([
      3.33, 7.5, 13.33, 5
    ])
  })

  test('keeps the fills the layer it replaced was given', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const button = (name: string) =>
      graph.createNode('COMPONENT', pageId, {
        name,
        width: 32,
        height: 40,
        fills: [colorToFill({ r: 0.95, g: 0.93, b: 0.97, a: 1 })]
      })
    const expand = button('Type=Expand')
    const collapse = button('Type=Collapse')
    const copy = swappedByFile(graph, expand, collapse, { fills: [] })

    graph.syncInstances(collapse.id)

    expect(copy.fills).toEqual([])
  })
})

const FIXED = { primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' } as const
const RED = colorToFill({ r: 1, g: 0, b: 0, a: 1 })
const BLUE = colorToFill({ r: 0, g: 0, b: 1, a: 1 })
const HUG = { primaryAxisSizing: 'HUG', counterAxisSizing: 'FIXED' } as const

function rowWithSwappedBadge({
  small = {},
  wide = {},
  setByRowAuthor = {},
  setByLayout = {},
  templateScale = 1,
  scale = 1
}: {
  small?: Partial<SceneNode>
  wide?: Partial<SceneNode>
  setByRowAuthor?: Partial<SceneNode>
  setByLayout?: Partial<SceneNode>
  templateScale?: number
  scale?: number
}) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const badge = (props: Partial<SceneNode>) =>
    graph.createNode('COMPONENT', pageId, {
      height: 20,
      layoutMode: 'HORIZONTAL',
      ...FIXED,
      ...props
    })
  const smallBadge = badge({ name: 'Small', width: 32, itemSpacing: 2, ...small })
  const wideBadge = badge({ name: 'Wide', width: 64, itemSpacing: 8, ...wide })
  const row = graph.createNode('COMPONENT', pageId, { name: 'Row', width: 200, height: 40 })
  const dot = graph.createNode('ELLIPSE', row.id, { name: 'Dot', width: 10, height: 10 })
  const template = expectDefined(graph.createInstance(smallBadge.id, row.id), 'template')
  if (templateScale !== 1) rescaleNodeTree(graph, template.id, templateScale)
  graph.updateNode(template.id, { ...setByRowAuthor, ...setByLayout })
  recordInstanceOverride(graph, template.id, Object.keys(setByRowAuthor))
  const placed = expectDefined(graph.createInstance(row.id, pageId), 'placed row')
  if (scale !== 1) rescaleNodeTree(graph, placed.id, scale)
  const copy = expectDefined(graph.getChildren(placed.id)[1], 'copy')
  graph.swapInstanceComponent(copy.id, wideBadge.id)
  const editRow = () => {
    graph.updateNode(dot.id, { opacity: 0.5 })
    graph.syncInstances(row.id)
  }
  return { graph, template, copy, smallBadge, wideBadge, row, editRow }
}

describe('an edit of the component around a swapped copy', () => {
  const cases: {
    name: string
    badges: Parameters<typeof rowWithSwappedBadge>[0]
    shows: Partial<SceneNode>
  }[] = [
    {
      name: 'leaves it as the badge it shows',
      badges: {},
      shows: { width: 64, itemSpacing: 8 }
    },
    {
      name: 'keeps a width the author gave the badge',
      badges: { setByRowAuthor: { width: 50 } },
      shows: { width: 50, height: 20, itemSpacing: 8 }
    },
    {
      name: 'keeps spacing the author gave the badge',
      badges: { setByRowAuthor: { itemSpacing: 3 } },
      shows: { width: 64, itemSpacing: 3 }
    },
    {
      name: 'keeps an effect style and its effects together',
      badges: {
        setByRowAuthor: { effectStyleId: 'style:glow' },
        wide: { effectStyleId: 'style:flat' }
      },
      shows: { effectStyleId: 'style:glow', effects: [] }
    },
    {
      name: 'takes no width the replaced badge hugged',
      badges: { small: HUG, setByLayout: { width: 44 } },
      shows: { width: 64, primaryAxisSizing: 'FIXED' }
    },
    {
      name: 'keeps a badge the author fixed that hugged',
      badges: { small: HUG, wide: HUG, setByRowAuthor: { width: 50, ...FIXED } },
      shows: { width: 50, primaryAxisSizing: 'FIXED' }
    },
    {
      name: 'takes the width at the scale of the placed row',
      badges: { scale: 2 },
      shows: { width: 128, height: 40, itemSpacing: 16 }
    },
    {
      name: 'takes the width at the scale the author gave the badge',
      badges: { templateScale: 2 },
      shows: { width: 128, height: 40, itemSpacing: 16 }
    },
    {
      name: 'keeps the width the author gave at the scale of the placed row',
      badges: { setByRowAuthor: { width: 50 }, scale: 0.7 },
      shows: { width: 35, height: 14 }
    }
  ]
  test.each(cases)('$name', ({ badges, shows }) => {
    const { copy, editRow } = rowWithSwappedBadge(badges)

    editRow()

    expect(copy).toMatchObject(shows)
  })

  test.each<{
    name: string
    setByRowAuthor: Partial<SceneNode>
    shows: Partial<SceneNode>
  }>([
    {
      name: 'a stroke weight on the paint of the badge it shows',
      setByRowAuthor: { strokeWeight: 2 },
      shows: { strokeWeight: 2, strokes: [expect.objectContaining({ ...RED, weight: 2 })] }
    },
    {
      name: 'a stroke paint at the weight of the badge it shows',
      setByRowAuthor: { strokes: [{ ...BLUE, weight: 1, align: 'INSIDE' }] },
      shows: { strokeWeight: 4, strokes: [expect.objectContaining({ ...BLUE, weight: 4 })] }
    },
    {
      name: 'one stroke side, the others of the badge it shows',
      setByRowAuthor: { independentStrokeWeights: true, borderTopWeight: 3 },
      shows: { borderTopWeight: 3, borderRightWeight: 4, borderBottomWeight: 4 }
    },
    {
      name: 'one corner, the others of the badge it shows',
      setByRowAuthor: { independentCorners: true, topLeftRadius: 3 },
      shows: { topLeftRadius: 3, topRightRadius: 8, bottomLeftRadius: 8 }
    }
  ])('keeps $name through every further edit', ({ setByRowAuthor, shows }) => {
    const { graph, template, copy, editRow } = rowWithSwappedBadge({
      small: { strokes: [{ ...BLUE, weight: 1, align: 'INSIDE' }] },
      wide: { strokes: [{ ...RED, weight: 4, align: 'INSIDE' }], cornerRadius: 8 }
    })
    graph.updateNode(template.id, setByRowAuthor)
    recordInstanceOverride(graph, template.id, Object.keys(setByRowAuthor))

    for (const edit of ['first', 'second', 'third']) {
      editRow()
      expect(copy, `${edit} edit`).toMatchObject(shows)
    }
  })

  const apart = { independentCorners: true, topLeftRadius: 1, topRightRadius: 2 }
  const sidesApart = { independentStrokeWeights: true, borderTopWeight: 1, borderRightWeight: 2 }
  test.each<{
    name: string
    small?: Partial<SceneNode>
    wide?: Partial<SceneNode>
    setByRowAuthor: Partial<SceneNode>
    shows: Partial<SceneNode>
  }>([
    {
      name: 'one corner of a badge that has them apart',
      small: apart,
      wide: { cornerRadius: 8 },
      setByRowAuthor: { topLeftRadius: 3 },
      shows: { independentCorners: true, topLeftRadius: 3, topRightRadius: 8, bottomLeftRadius: 8 }
    },
    {
      name: 'one radius for every corner of a badge that has them joined',
      wide: apart,
      setByRowAuthor: { cornerRadius: 3 },
      shows: { independentCorners: false, cornerRadius: 3 }
    },
    {
      name: 'one stroke side of a badge that has them apart',
      small: sidesApart,
      wide: { strokeWeight: 4 },
      setByRowAuthor: { borderTopWeight: 3 },
      shows: { independentStrokeWeights: true, borderTopWeight: 3, borderRightWeight: 4 }
    },
    {
      name: 'one weight for every stroke side of a badge that has them joined',
      wide: sidesApart,
      setByRowAuthor: { strokeWeight: 3 },
      shows: { independentStrokeWeights: false, strokeWeight: 3 }
    },
    {
      name: 'no corners apart that only the replaced badge has',
      small: apart,
      wide: { cornerRadius: 8 },
      setByRowAuthor: {},
      shows: { independentCorners: false, cornerRadius: 8 }
    }
  ])('draws $name from the swap on', ({ small, wide, setByRowAuthor, shows }) => {
    const { copy, editRow } = rowWithSwappedBadge({ small, wide, setByRowAuthor })
    expect(copy, 'swap').toMatchObject(shows)

    for (const edit of ['first', 'second', 'third']) {
      editRow()
      expect(copy, `${edit} edit`).toMatchObject(shows)
    }
  })

  test.each<{
    name: string
    small: Partial<SceneNode>
    wide: Partial<SceneNode>
    boundSide: 'topLeftRadius' | 'borderTopWeight'
    shows: Partial<SceneNode>
  }>([
    {
      name: 'one corner',
      small: apart,
      wide: { cornerRadius: 8 },
      boundSide: 'topLeftRadius',
      shows: { independentCorners: true, topLeftRadius: 5, topRightRadius: 8 }
    },
    {
      name: 'one stroke side',
      small: sidesApart,
      wide: { strokeWeight: 4 },
      boundSide: 'borderTopWeight',
      shows: { independentStrokeWeights: true, borderTopWeight: 5, borderRightWeight: 4 }
    }
  ])(
    'draws $name the author binds on a badge that has them apart',
    ({ small, wide, boundSide, shows }) => {
      for (const claims of [
        ['boundVariables', `boundVariables/${boundSide}`],
        ['boundVariables']
      ]) {
        const { graph, template, copy, editRow } = rowWithSwappedBadge({ small, wide })
        const sizes = graph.createCollection('Sizes')
        const size = graph.createVariable('Size', 'FLOAT', sizes.id, 5).id
        graph.updateNode(template.id, { [boundSide]: 5, boundVariables: { [boundSide]: size } })
        recordInstanceOverride(graph, template.id, claims)

        for (const edit of ['first', 'second', 'third']) {
          editRow()
          expect(copy, `${edit} edit, ${claims.join(' and ')}`).toMatchObject({
            ...shows,
            boundVariables: { [boundSide]: size }
          })
        }
      }
    }
  )

  test('keeps every binding the row author claims when a card author binds one more', () => {
    const { graph, template, smallBadge, wideBadge, row, editRow } = rowWithSwappedBadge({
      small: apart,
      wide: { cornerRadius: 8 }
    })
    const sizes = graph.createCollection('Sizes')
    const variable = (name: string, value: number) =>
      graph.createVariable(name, 'FLOAT', sizes.id, value).id
    const radius = variable('Radius', 5)
    const padding = variable('Padding', 3)
    const gap = variable('Gap', 7)
    graph.bindVariable(smallBadge.id, 'paddingLeft', padding)
    graph.updateNode(template.id, {
      topLeftRadius: 5,
      paddingLeft: 3,
      boundVariables: { topLeftRadius: radius, paddingLeft: padding }
    })
    recordInstanceOverride(graph, template.id, ['boundVariables'])
    graph.syncInstances(row.id)
    const pageId = graph.getPages()[0].id
    const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 300, height: 80 })
    const rowInCard = expectDefined(graph.createInstance(row.id, card.id), 'row in card')
    const badgeInCard = expectDefined(graph.getChildren(rowInCard.id)[1], 'badge in card')
    graph.bindVariable(badgeInCard.id, 'itemSpacing', gap)
    const placed = expectDefined(graph.createInstance(card.id, pageId), 'placed card')
    const placedRow = expectDefined(graph.getChildren(placed.id)[0], 'placed row')
    const copy = expectDefined(graph.getChildren(placedRow.id)[1], 'copy')
    const shows = {
      independentCorners: true,
      topLeftRadius: 5,
      topRightRadius: 8,
      boundVariables: { topLeftRadius: radius, paddingLeft: padding, itemSpacing: gap }
    }

    graph.swapInstanceComponent(copy.id, wideBadge.id)
    expect(copy, 'swap').toMatchObject(shows)

    editRow()
    expect(copy, 'edit of the row').toMatchObject(shows)

    graph.updateNode(wideBadge.id, { opacity: 0.5 })
    graph.syncInstances(wideBadge.id)
    expect(copy, 'edit of the badge it shows').toMatchObject(shows)
  })

  test('joins the corners like the badge it shows when the author binds only its spacing', () => {
    const { graph, template, copy, editRow } = rowWithSwappedBadge({
      small: apart,
      wide: { cornerRadius: 8 }
    })
    const sizes = graph.createCollection('Sizes')
    const gap = graph.createVariable('Gap', 'FLOAT', sizes.id, 5).id
    graph.updateNode(template.id, { itemSpacing: 5, boundVariables: { itemSpacing: gap } })
    recordInstanceOverride(graph, template.id, ['boundVariables'])

    editRow()

    expect(copy).toMatchObject({ independentCorners: false, cornerRadius: 8, itemSpacing: 5 })
  })

  test('takes everything from the component a recorded swap names, in the edit that brings it', () => {
    const { graph, copy, wideBadge, editRow } = rowWithSwappedBadge({ wide: { strokes: [] } })
    const sizes = graph.createCollection('Sizes')
    const wideGap = graph.createVariable('Wide gap', 'FLOAT', sizes.id, 8).id
    const tallGap = graph.createVariable('Tall gap', 'FLOAT', sizes.id, 11).id
    const tallBadge = graph.createNode('COMPONENT', expectDefined(wideBadge.parentId, 'page'), {
      name: 'Tall',
      fills: [RED]
    })
    graph.bindVariable(wideBadge.id, 'itemSpacing', wideGap)
    graph.bindVariable(tallBadge.id, 'itemSpacing', tallGap)
    editRow()
    expect(copy.boundVariables).toEqual({ itemSpacing: wideGap })
    setLayerOverride(graph, copy, 'componentId', tallBadge.id)

    for (const edit of ['first', 'second']) {
      editRow()
      expect(copy, `${edit} edit`).toMatchObject({
        componentId: tallBadge.id,
        itemSpacing: 11,
        boundVariables: { itemSpacing: tallGap },
        fills: [RED]
      })
    }
  })

  test('follows a resize of the badge it shows, not of the one it replaced', () => {
    const { graph, copy, smallBadge, wideBadge, row, editRow } = rowWithSwappedBadge({})
    editRow()

    graph.updateNode(smallBadge.id, { width: 40 })
    graph.syncInstancesTogether([smallBadge.id, row.id])
    expect(copy.width).toBe(64)

    graph.updateNode(wideBadge.id, { width: 90 })
    graph.syncInstances(wideBadge.id)
    editRow()
    expect(copy.width).toBe(90)

    graph.swapInstanceComponent(copy.id, smallBadge.id)
    editRow()
    expect(copy.width).toBe(40)
  })

  test('stretches a width the author gives the badge with a row placed wider, not the badge itself', () => {
    const { graph, template, copy, row, editRow } = rowWithSwappedBadge({
      setByRowAuthor: { horizontalConstraint: 'STRETCH' }
    })
    const placed = expectDefined(graph.getNode(expectDefined(copy.parentId, 'row id')), 'row')
    graph.updateNode(placed.id, { width: row.width + 100 })
    recordInstanceOverride(graph, placed.id, ['width'])
    editRow()
    expect(copy.width).toBe(64)

    graph.updateNode(template.id, { width: 50 })
    recordInstanceOverride(graph, template.id, ['width'])
    editRow()
    expect(copy.width).toBe(150)
  })

  test('keeps what the author gave the badge once the replaced one is given the same', () => {
    const { graph, template, copy, smallBadge, row, editRow } = rowWithSwappedBadge({})
    const byHand = { width: 50, itemSpacing: 6 }
    graph.updateNode(template.id, byHand)
    recordInstanceOverride(graph, template.id, Object.keys(byHand))
    editRow()
    expect(copy).toMatchObject(byHand)

    graph.updateNode(smallBadge.id, byHand)
    graph.syncInstancesTogether([smallBadge.id, row.id])

    expect(copy).toMatchObject(byHand)
  })

  test('keeps what the author gave the badge over variables of the one it shows', () => {
    const { graph, template, copy, wideBadge, editRow } = rowWithSwappedBadge({})
    const sizes = graph.createCollection('Sizes')
    graph.bindVariable(wideBadge.id, 'width', graph.createVariable('W', 'FLOAT', sizes.id, 64).id)
    graph.bindVariable(
      wideBadge.id,
      'itemSpacing',
      graph.createVariable('G', 'FLOAT', sizes.id, 8).id
    )
    const byHand = { width: 50, itemSpacing: 3 }
    graph.updateNode(template.id, byHand)
    recordInstanceOverride(graph, template.id, Object.keys(byHand))

    editRow()
    expect(copy).toMatchObject({ ...byHand, boundVariables: {} })
    graph.syncInstances(wideBadge.id)
    editRow()
    expect(copy).toMatchObject(byHand)
  })

  test('leaves it at the size of the replaced badge when a file saved it there', () => {
    const { graph, copy, smallBadge, row, editRow } = rowWithSwappedBadge({})
    graph.updateNode(copy.id, { width: 32 })

    editRow()
    expect(copy).toMatchObject({ width: 32, itemSpacing: 8 })

    graph.updateNode(smallBadge.id, { width: 40 })
    graph.syncInstancesTogether([smallBadge.id, row.id])
    expect(copy.width).toBe(40)
  })

  test('keeps the name it got from the swap until the author names the badge', () => {
    const { graph, template, copy, editRow } = rowWithSwappedBadge({})
    editRow()
    expect(copy.name).toBe('Wide')

    graph.updateNode(template.id, { name: 'Status' })
    recordInstanceOverride(graph, template.id, ['name'])
    editRow()
    expect(copy.name).toBe('Status')
  })

  test('keeps a width the placed row gave it', () => {
    const { graph, copy, editRow } = rowWithSwappedBadge({})
    graph.updateNode(copy.id, { width: 77 })
    recordInstanceOverride(graph, copy.id, ['width'])

    editRow()

    expect(copy.width).toBe(77)
  })

  test('takes the bindings of the badge it shows and keeps those the author made', () => {
    const { graph, template, copy, smallBadge, wideBadge, editRow } = rowWithSwappedBadge({})
    const sizes = graph.createCollection('Sizes')
    const variable = (name: string, value: number) =>
      graph.createVariable(name, 'FLOAT', sizes.id, value).id
    const tight = variable('Tight', 32)
    const roomy = variable('Roomy', 64)
    const gap = variable('Gap', 5)
    graph.bindVariable(smallBadge.id, 'width', tight)
    graph.bindVariable(wideBadge.id, 'width', roomy)
    graph.syncInstancesTogether([smallBadge.id, wideBadge.id])
    graph.updateNode(template.id, {
      boundVariables: { ...template.boundVariables, itemSpacing: gap },
      itemSpacing: 5
    })
    recordInstanceOverride(graph, template.id, ['boundVariables', 'boundVariables/itemSpacing'])

    editRow()

    expect(copy.boundVariables).toEqual({ width: roomy, itemSpacing: gap })
    expect([copy.width, copy.itemSpacing]).toEqual([64, 5])
  })
})
