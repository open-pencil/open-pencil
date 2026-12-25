import { describe, expect, expectTypeOf, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'
import {
  CLEARED_STYLE,
  OVERRIDE_FIELDS,
  UNCLAIMED_OVERRIDE_FIELDS,
  type UnencodedOverrideField
} from '#fig/instance-overrides/fields'
import { symbolDataOf } from '#fig/instance-overrides/types'
import { FigBlobTable, sceneNodeToKiwi } from '#fig/node-change/index'
import { FIGMA_AUTO_DECORATION_LENGTH } from '#fig/node-change/text/values'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  INSTANCE_OVERRIDE_FIELDS,
  instanceFieldSpec,
  isOverridableField,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'
import { pageRecords } from '@open-pencil/test-support/fig/page'

describe('the .fig claim table', () => {
  test('encodes every field an instance may override, or says why it does not', () => {
    expectTypeOf<UnencodedOverrideField>().toEqualTypeOf<never>()
    const claimed = new Set<string>(
      Object.values(OVERRIDE_FIELDS).flatMap((field): string[] => [...field.scene])
    )
    const unclaimed: string[] = INSTANCE_OVERRIDE_FIELDS.filter((field) => !claimed.has(field))
    expect(unclaimed.toSorted()).toEqual(Object.keys(UNCLAIMED_OVERRIDE_FIELDS).toSorted())
  })

  test('claims only fields the registry knows, and lists none it claims as unclaimed', () => {
    for (const claim of Object.values(OVERRIDE_FIELDS))
      for (const field of claim.scene) expect(instanceFieldSpec(field)).toBeDefined()
    for (const field of Object.keys(UNCLAIMED_OVERRIDE_FIELDS))
      expect(isOverridableField(field)).toBe(true)
  })
})

/** A component locked to 2:1 and an instance of it, as records. */
function lockedComponent(instance: Partial<NodeChange>): NodeChange[] {
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: 'a' } },
    {
      guid: guid(3),
      type: 'SYMBOL',
      parentIndex: { guid: guid(2), position: 'a' },
      size: { x: 200, y: 100 },
      targetAspectRatio: { value: { x: 2, y: 1 } }
    },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(2), position: 'b' },
      size: { x: 200, y: 100 },
      symbolData: { symbolID: guid(3), symbolOverrides: [] },
      ...instance
    } as NodeChange
  ]
}

// Figma lists an unlocked instance's `targetAspectRatio` as its override (desktop 126, live) and
// claims Figma's empty ratio for it.
describe('an instance unlocked from its component’s aspect ratio', () => {
  test('claims the empty ratio, so it stays unlocked when read back', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id, {
      width: 200,
      height: 100,
      targetAspectRatio: { x: 2, y: 1 }
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    graph.updateNode(instance.id, { targetAspectRatio: null })
    recordInstanceOverride(graph, instance.id, ['targetAspectRatio'])

    const [change] = sceneNodeToKiwi(
      graph.getNode(instance.id) ?? instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      new FigBlobTable()
    )
    const claims = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claims.map(({ targetAspectRatio }) => targetAspectRatio)).toEqual([{}])

    const { graph: read, sources } = materializeDocument(
      lockedComponent({
        symbolData: {
          symbolID: guid(3),
          symbolOverrides: [{ guidPath: { guids: [guid(3)] }, targetAspectRatio: {} }]
        }
      } as Partial<NodeChange>)
    )
    const unlocked = expectDefined(read.getNode(sources.get('1:4') ?? ''))
    expect(unlocked.targetAspectRatio).toBeNull()
    expect([...unlocked.instanceOverrides.self.keys()]).toEqual(['targetAspectRatio'])
  })
})

const under = (parent: number, position = '!') => ({ guid: guid(parent), position })

const STACK = 10
const LABEL = 11
const STYLED = 12
const GRID_STYLE = 30
const OTHER_GRID_STYLE = 31

const GRID: NonNullable<NodeChange['layoutGrids']> = [
  {
    type: 'STRETCH',
    axis: 'X',
    visible: true,
    numSections: 4,
    offset: 0,
    sectionSize: 10,
    gutterSize: 10,
    color: { r: 1, g: 0, b: 0, a: 0.1 },
    pattern: 'STRIPES'
  }
]

const RED: NonNullable<NodeChange['textDecorationFillPaints']> = [
  { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
]

const text = (localID: number, name: string, fields: Partial<NodeChange>): NodeChange => ({
  guid: guid(localID),
  type: 'TEXT',
  phase: 'CREATED',
  name,
  parentIndex: under(3, String.fromCharCode(97 + localID)),
  size: { x: 80, y: 20 },
  fontSize: 12,
  fontName: { family: 'Inter', style: 'Regular', postscript: '' },
  textData: { characters: 'One\nTwo' },
  textDecoration: 'UNDERLINE',
  ...fields
})

/** A card component with a clipped, limited stack and two text layers, and an instance of it. */
function records(claim: Partial<NodeChange>, target: number, scale = 1): NodeChange[] {
  return [
    ...pageRecords({ document: 1, page: 2, name: 'Page', fields: { phase: 'CREATED' } }),
    {
      guid: guid(5),
      type: 'CANVAS',
      phase: 'CREATED',
      internalOnly: true,
      parentIndex: under(1, '~')
    },
    ...[GRID_STYLE, OTHER_GRID_STYLE].map((localID): NodeChange => ({
      guid: guid(localID),
      type: 'FRAME',
      phase: 'CREATED',
      name: `Grid ${localID}`,
      styleType: 'GRID',
      parentIndex: under(5, String.fromCharCode(97 + localID - GRID_STYLE)),
      layoutGrids: GRID
    })),
    {
      guid: guid(3),
      type: 'SYMBOL',
      phase: 'CREATED',
      name: 'Card',
      parentIndex: under(2, 'a'),
      size: { x: 400, y: 400 }
    },
    {
      guid: guid(STACK),
      type: 'FRAME',
      phase: 'CREATED',
      name: 'Stack',
      parentIndex: under(3, 'a'),
      size: { x: 120, y: 40 },
      stackMode: 'HORIZONTAL',
      frameMaskDisabled: false,
      minSize: { value: { x: 50, y: 10 } },
      maxSize: { value: { x: 300, y: Number.POSITIVE_INFINITY } },
      styleIdForGrid: { guid: guid(GRID_STYLE) },
      layoutGrids: GRID
    },
    text(LABEL, 'Label', {}),
    text(STYLED, 'Styled', {
      paragraphIndent: 10,
      leadingTrim: 'CAP_HEIGHT',
      listSpacing: 5,
      hangingList: true,
      textDecorationStyle: 'DOTTED',
      textDecorationSkipInk: false,
      textDecorationThickness: { value: 2, units: 'PIXELS' },
      textUnderlineOffset: { value: 3, units: 'PIXELS' },
      textDecorationFillPaints: RED,
      fontVariantNumericSpacing: 'TABULAR'
    }),
    {
      guid: guid(4),
      type: 'INSTANCE',
      phase: 'CREATED',
      name: 'Card',
      parentIndex: under(2, 'b'),
      size: { x: 400 * scale, y: 400 * scale },
      symbolData: {
        symbolID: guid(3),
        symbolOverrides: [{ guidPath: { guids: [guid(target)] }, ...claim }],
        ...(scale === 1 ? {} : { uniformScaleFactor: scale })
      }
    } as NodeChange
  ]
}

/** The instance's claim on its one claimed layer as this package writes it back. */
function writtenClaim(graph: SceneGraph, instance: SceneNode): Record<string, unknown> {
  const [change] = sceneNodeToKiwi(instance, guid(2), 0, { value: 100 }, graph, new FigBlobTable())
  const claims = (symbolDataOf(change)?.symbolOverrides ?? []).filter(
    (claim) => claim.guidPath?.guids?.length === 1 && claim.name === undefined
  )
  expect(claims).toHaveLength(1)
  return claims[0]
}

interface ClaimCase {
  claim: Partial<NodeChange>
  target: number
  shows: Partial<SceneNode>
  scene: (keyof SceneNode)[]
  /** What the claim writes back where it differs from what was read, such as a paint's defaults. */
  written?: Partial<NodeChange>
  scale?: number
}

/** Each raw field with the encoding Figma writes for it (desktop 126, clipboard and saved files). */
const CASES: Record<string, ClaimCase> = {
  'a raised minimum width': {
    claim: { minSize: { value: { x: 80, y: 0 } } },
    target: STACK,
    shows: { minWidth: 80, minHeight: null },
    scene: ['minWidth', 'minHeight']
  },
  'cleared minimums': {
    claim: { minSize: {} },
    target: STACK,
    shows: { minWidth: null, minHeight: null },
    scene: ['minWidth', 'minHeight']
  },
  'a maximum height': {
    claim: { maxSize: { value: { x: 300, y: 90 } } },
    target: STACK,
    shows: { maxWidth: 300, maxHeight: 90 },
    scene: ['maxWidth', 'maxHeight']
  },
  'cleared maximums': {
    claim: { maxSize: {} },
    target: STACK,
    shows: { maxWidth: null, maxHeight: null },
    scene: ['maxWidth', 'maxHeight']
  },
  'a minimum in a scaled instance': {
    claim: { minSize: { value: { x: 80, y: 0 } } },
    target: STACK,
    shows: { minWidth: 160 },
    scene: ['minWidth', 'minHeight'],
    scale: 2
  },
  wrapping: {
    claim: { stackWrap: 'WRAP' },
    target: STACK,
    shows: { layoutWrap: 'WRAP' },
    scene: ['layoutWrap']
  },
  'a reversed stacking order': {
    claim: { stackReverseZIndex: true },
    target: STACK,
    shows: { itemReverseZIndex: true },
    scene: ['itemReverseZIndex']
  },
  'content left unclipped': {
    claim: { frameMaskDisabled: true },
    target: STACK,
    shows: { clipsContent: false },
    scene: ['clipsContent']
  },
  // The layer keeps the grids the style gave it as its own, as Figma claims them with it.
  'a cleared grid style': {
    claim: { styleIdForGrid: CLEARED_STYLE },
    target: STACK,
    shows: { gridStyleId: null },
    scene: ['gridStyleId', 'layoutGrids'],
    written: { styleIdForGrid: CLEARED_STYLE, layoutGrids: GRID }
  },
  'a paragraph indent': {
    claim: { paragraphIndent: 12 },
    target: LABEL,
    shows: { paragraphIndent: 12 },
    scene: ['paragraphIndent']
  },
  'a scaled paragraph indent': {
    claim: { paragraphIndent: 12 },
    target: LABEL,
    shows: { paragraphIndent: 24 },
    scene: ['paragraphIndent'],
    scale: 2
  },
  'a decoration style': {
    claim: { textDecorationStyle: 'WAVY' },
    target: LABEL,
    shows: { textDecorationStyle: 'WAVY' },
    scene: ['textDecorationStyle']
  },
  'a decoration thickness': {
    claim: { textDecorationThickness: { value: 3, units: 'PIXELS' } },
    target: LABEL,
    shows: { textDecorationThickness: pixelLength(3) },
    scene: ['textDecorationThickness']
  },
  'an underline offset': {
    claim: { textUnderlineOffset: { value: 4, units: 'PIXELS' } },
    target: LABEL,
    shows: { textUnderlineOffset: pixelLength(4) },
    scene: ['textUnderlineOffset']
  },
  'a decoration colour': {
    claim: { textDecorationFillPaints: RED },
    target: LABEL,
    shows: {},
    scene: ['textDecorationFills'],
    written: { textDecorationFillPaints: [{ ...RED[0], blendMode: 'NORMAL' }] }
  },
  'decorations through ink': {
    claim: { textDecorationSkipInk: false },
    target: LABEL,
    shows: { textDecorationSkipInk: false },
    scene: ['textDecorationSkipInk']
  },
  'a trimmed leading': {
    claim: { leadingTrim: 'CAP_HEIGHT' },
    target: LABEL,
    shows: { leadingTrim: 'CAP_HEIGHT' },
    scene: ['leadingTrim']
  },
  'list spacing': {
    claim: { listSpacing: 8 },
    target: LABEL,
    shows: { listSpacing: 8 },
    scene: ['listSpacing']
  },
  'a hanging list': {
    claim: { hangingList: true },
    target: LABEL,
    shows: { hangingList: true },
    scene: ['hangingList']
  },
  'paragraph defaults over a styled component': {
    claim: { paragraphIndent: 0, leadingTrim: 'NONE', hangingList: false, listSpacing: 0 },
    target: STYLED,
    shows: { paragraphIndent: 0, leadingTrim: 'NONE', hangingList: false, listSpacing: 0 },
    scene: ['paragraphIndent', 'leadingTrim', 'hangingList', 'listSpacing']
  },
  'decoration defaults over a styled component': {
    claim: {
      textDecorationFillPaints: [],
      textDecorationSkipInk: true,
      textUnderlineOffset: FIGMA_AUTO_DECORATION_LENGTH,
      textDecorationThickness: FIGMA_AUTO_DECORATION_LENGTH,
      textDecorationStyle: 'SOLID'
    } as Partial<NodeChange>,
    target: STYLED,
    shows: {
      textDecorationFills: [],
      textDecorationSkipInk: true,
      textUnderlineOffset: null,
      textDecorationThickness: null,
      textDecorationStyle: 'SOLID'
    },
    scene: [
      'textDecorationFills',
      'textDecorationSkipInk',
      'textUnderlineOffset',
      'textDecorationThickness',
      'textDecorationStyle'
    ]
  },
  'font features': {
    claim: {
      fontVariantCommonLigatures: true,
      fontVariantContextualLigatures: true,
      fontVariantDiscretionaryLigatures: false,
      fontVariantHistoricalLigatures: false,
      fontVariantOrdinal: false,
      fontVariantSlashedZero: true,
      fontVariantNumericFigure: 'NORMAL',
      fontVariantNumericSpacing: 'TABULAR',
      fontVariantNumericFraction: 'NORMAL',
      fontVariantCaps: 'NORMAL',
      fontVariantPosition: 'NORMAL',
      toggledOnOTFeatures: ['SS01'],
      toggledOffOTFeatures: []
    } as Partial<NodeChange>,
    target: LABEL,
    shows: {
      fontFeatures: [
        { tag: 'LIGA', enabled: true },
        { tag: 'CALT', enabled: true },
        { tag: 'DLIG', enabled: false },
        { tag: 'HLIG', enabled: false },
        { tag: 'ORDN', enabled: false },
        { tag: 'ZERO', enabled: true },
        { tag: 'TNUM', enabled: true },
        { tag: 'SS01', enabled: true }
      ]
    },
    scene: ['fontFeatures']
  },
  'a superscript position': {
    claim: { fontVariantPosition: 'SUPER' },
    target: LABEL,
    shows: { fontFeatures: [{ tag: 'SUPS', enabled: true }] },
    scene: ['fontFeatures']
  },
  'font features cleared over a styled component': {
    claim: {
      fontVariantCommonLigatures: true,
      fontVariantContextualLigatures: true,
      fontVariantDiscretionaryLigatures: false,
      fontVariantHistoricalLigatures: false,
      fontVariantOrdinal: false,
      fontVariantSlashedZero: false,
      fontVariantNumericFigure: 'NORMAL',
      fontVariantNumericSpacing: 'NORMAL',
      fontVariantNumericFraction: 'NORMAL',
      fontVariantCaps: 'NORMAL',
      fontVariantPosition: 'NORMAL',
      toggledOnOTFeatures: [],
      toggledOffOTFeatures: []
    } as Partial<NodeChange>,
    target: STYLED,
    shows: {},
    scene: ['fontFeatures']
  }
}

const LAYER_NAMES: Record<number, string> = {
  [STACK]: 'Stack',
  [LABEL]: 'Label',
  [STYLED]: 'Styled'
}

function copyNamed(graph: SceneGraph, root: SceneNode, name: string): SceneNode {
  const children = graph.getChildren(root.id)
  return expectDefined(
    children.find((child) => child.name === name),
    name
  )
}

describe('instance claims Figma writes', () => {
  for (const [name, { claim, target, shows, scene, written, scale = 1 }] of Object.entries(CASES)) {
    test(`${name}, read and written back as Figma writes them`, () => {
      const { graph, sources } = materializeDocument(records(claim, target, scale))
      const instance = expectDefined(graph.getNode(sources.get('1:4') ?? ''))
      expect(copyNamed(graph, instance, LAYER_NAMES[target])).toMatchObject(shows)
      const [recorded] = instance.instanceOverrides.layers.values()
      expect([...recorded.keys()].toSorted()).toEqual([...scene].toSorted())

      const back = writtenClaim(graph, instance)
      for (const [raw, value] of Object.entries(written ?? claim)) expect(back[raw]).toEqual(value)
    })
  }

  // An instance that binds a layer's spacing and unbinds it keeps the value with an empty entry
  // for the binding it cleared (desktop 126, live clipboard).
  test('an unbound spacing keeps its value and the cleared binding', () => {
    const claim = {
      stackSpacing: 24,
      parameterConsumptionMap: { entries: [{ variableField: 'STACK_SPACING' }] }
    } as Partial<NodeChange>
    const { graph, sources } = materializeDocument(records(claim, STACK))
    const instance = expectDefined(graph.getNode(sources.get('1:4') ?? ''))
    expect(copyNamed(graph, instance, 'Stack').itemSpacing).toBe(24)
    const [recorded] = instance.instanceOverrides.layers.values()
    expect(Object.fromEntries(recorded)).toEqual({
      itemSpacing: 24,
      boundVariables: {},
      'boundVariables/itemSpacing': null
    })
    const back = writtenClaim(graph, instance)
    expect([back.stackSpacing, back.parameterConsumptionMap]).toEqual([
      24,
      claim.parameterConsumptionMap
    ])
  })

  test('another grid style, shown by the copy and named by the claim written back', () => {
    const { graph, sources } = materializeDocument(
      records({ styleIdForGrid: { guid: guid(OTHER_GRID_STYLE) } }, STACK)
    )
    const instance = expectDefined(graph.getNode(sources.get('1:4') ?? ''))
    const style = sources.get(`1:${OTHER_GRID_STYLE}`)
    expect(copyNamed(graph, instance, 'Stack').gridStyleId).toBe(expectDefined(style))
    expect(writtenClaim(graph, instance).styleIdForGrid).not.toEqual(CLEARED_STYLE)
  })
})
