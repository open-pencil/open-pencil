import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'

import { addresses } from '#pixso/forward/paths.mjs'
import { project as projectWithSchema } from '#pixso/forward/project.mjs'
import { compileTargetSchema } from '#pixso/forward/target-schema'

import { encodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
import { readPixsoArchive, writePixsoArchive } from '@open-pencil/pixso'

import { schemaBytes } from './target.fixture.mjs'
const target = compileTargetSchema(schemaBytes)
const project = (source, paths, options) => projectWithSchema(source, paths, target, options)
const g = (localID) => ({ sessionID: 0, localID })
const layer = (i, t, props = {}) => ({
  guid: g(i),
  type: t,
  phase: 'CREATED',
  name: `row ${i}`,
  ...(i ? { parentIndex: { guid: g(i === 1 ? 0 : 1), position: `!${i}` } } : {}),
  ...props
})
const assetRef = { key: 'one', version: '9:13' }
const paint = { type: 'SOLID', visible: true, opacity: 0.25, color: { r: 1, g: 0.5, b: 0, a: 1 } }
const path = new Uint8Array(19)
path[0] = 1
path[9] = 2
path[18] = 0
const view = new DataView(path.buffer)
view.setFloat32(5, 0.5, true)
view.setFloat32(14, -0.25, true)
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])
const hash = createHash('sha1').update(png).digest('hex')
function doc() {
  return {
    nodeChanges: [
      layer(0, 'DOCUMENT'),
      layer(1, 'CANVAS'),
      layer(2, 'TEXT', {
        textData: {
          characters: 'A',
          lines: [{ lineType: 'PLAIN', styleId: 0, sourceDirectionality: 'LTR' }]
        },
        derivedTextData: {
          layoutSize: { x: 12, y: 14 },
          glyphs: [
            {
              commandsBlob: 0,
              firstCharacter: 0,
              fontSize: 12,
              position: { x: 2, y: 11 },
              advance: 0.75,
              rotation: 0
            }
          ]
        },
        fontName: { family: 'Inter', style: 'Regular', postscript: 'Inter-Regular' },
        lineHeight: { value: 100, units: 'PERCENT' },
        letterSpacing: { value: 2, units: 'PERCENT' },
        fillPaints: [paint],
        styleIdForFill: { assetRef },
        guides: [{ guid: g(12), axis: 'X', offset: 7 }]
      }),
      layer(3, 'ROUNDED_RECTANGLE', {
        fillGeometry: [{ commandsBlob: 0, windingRule: 'NONZERO', styleID: 0 }]
      }),
      layer(4, 'ROUNDED_RECTANGLE', { styleType: 'FILL', ...assetRef, fillPaints: [paint] }),
      layer(5, 'ROUNDED_RECTANGLE', { styleType: 'FILL', key: 'one', version: '9:14' })
    ],
    blobs: [path],
    images: [[hash, png]],
    thumbnailPNG: png
  }
}
async function roundtrip(src) {
  const before = structuredClone(src)
  const { archive, audit } = project(src, addresses(src.nodeChanges))
  const encoded = await writePixsoArchive(archive),
    decoded = await readPixsoArchive(encoded)
  expect(decoded).toEqual(archive)
  expect(src).toEqual(before)
  return { ...decoded, nodes: decoded.message.pixsoNodes, audit }
}
test('FIG is the only design input: build a v10.04 container, resolve exact styles and preserve editable text and media', async () => {
  const { nodes, members, version, documentMember } = await roundtrip(doc())
  expect(nodes.map((n) => n.type)).toEqual([
    'CANVAS',
    'TEXT',
    'RECTANGLE',
    'RECTANGLE',
    'RECTANGLE'
  ])
  expect(version.kiwi_version).toBe('v10.04')
  expect(documentMember.endsWith('.pix')).toBe(true)
  expect(members.get(hash + '.png')).toEqual(png)
  expect(members.get(hash + '.thumb.png')).toEqual(png)
  expect(nodes[1]).toMatchObject({
    inheritFillStyleID: g(4),
    textData: {
      characters: 'A',
      layoutSize: { x: 12, y: 14 },
      paragraphStyle: [{ listType: 'PLAIN', sourceDirectionality: 'LTR' }]
    },
    lineHeight: { units: 'RAW', value: 1 },
    letterSpacing: { units: 'PERCENT', value: Math.fround(0.02) },
    guides: [{ guid: g(12), axis: 'Y', offset: 0, distance: 7 }]
  })
  expect(nodes[1].fillPaints[0].color).toEqual({ r: 255, g: 127.5, b: 0, a: 63.75 })
})
test('solid color alpha is preserved when FIG omits paint opacity', async () => {
  const s = doc()
  s.nodeChanges[2].fillPaints = [
    { type: 'SOLID', color: { r: 1, g: 0.5, b: 0, a: 0.25 } },
    { type: 'SOLID', color: { r: 1, g: 0.5, b: 0, a: 0.25 }, opacity: 1 },
    { type: 'SOLID', color: { r: 1, g: 0.5, b: 0, a: 1 }, opacity: 0 }
  ]
  const { nodes } = await roundtrip(s)
  expect(nodes[1].fillPaints.map((p) => [p.color.a, p.opacity])).toEqual([
    [63.75, undefined],
    [63.75, 1],
    [0, 0]
  ])
})
test('solid paint rejects competing color alpha and opacity even in diagnostic mode', () => {
  const s = doc()
  s.nodeChanges[2].fillPaints = [{ ...paint, color: { ...paint.color, a: 0.5 } }]
  expect(() => project(s, addresses(s.nodeChanges), { diagnostic: true })).toThrow(
    'doubly translucent paint'
  )
})
test('strip only the FIG initial CLOSE, preserve inner contours and encode space as empty', async () => {
  for (const source of [Uint8Array.of(0, ...path, ...path), Uint8Array.of(0)]) {
    const s = doc()
    s.blobs[0] = source
    const { nodes, message } = await roundtrip(s)
    const b = message.blobs[nodes[1].textData.glyphs[0].blobIndex].bytes
    expect(b.length).toBe(source.length - 1)
    if (b.length) expect([b[0], b[18], b[19], b[37]]).toEqual([1, 0, 1, 0])
    expect(message.blobs[0].bytes).toEqual(source)
  }
})
test('reject malformed contours rather than guessing how to close them', () => {
  for (const bytes of [Uint8Array.of(0, 0, ...path), path.slice(0, -1), path.slice(9)]) {
    const s = doc()
    s.blobs[0] = bytes
    expect(() => project(s, addresses(s.nodeChanges))).toThrow(/glyph/)
  }
})
test('short style arrays inherit the text layer for the remaining UTF-16 units', async () => {
  const s = doc(),
    data = s.nodeChanges[2].textData
  Object.assign(data, {
    characters: 'A🙂',
    characterStyleIDs: [1],
    styleOverrideTable: [{ styleID: 1, fontSize: 21 }]
  })
  expect((await roundtrip(s)).nodes[1].textData.characterStyleIDs).toEqual([1, 0, 0])
  data.characters = ''
  expect(() => project(s, addresses(s.nodeChanges))).toThrow(/style range/)
})
test('when a geometry blob also describes a glyph, only that glyph reverses the y axis', async () => {
  const { nodes, message } = await roundtrip(doc())
  const glyph = nodes[1].textData.glyphs[0],
    geom = nodes[2].fillGeometry[0]
  expect(glyph).toMatchObject({
    firstCharacter: 0,
    position: { x: 2, y: 11 },
    fontSize: 12,
    advance: 0.75
  })
  expect(message.blobs[geom.blobIndex].bytes).toEqual(path)
  const b = message.blobs[glyph.blobIndex].bytes,
    d = new DataView(b.buffer, b.byteOffset, b.byteLength)
  expect([d.getFloat32(5, true), d.getFloat32(14, true)]).toEqual([-0.5, 0.25])
})
test('plain resize-to-fit groups do not clip; hugging stacks remain frames and ordinary frames retain clipping', async () => {
  const s = doc()
  s.nodeChanges.push(
    layer(6, 'FRAME', { resizeToFit: true, frameMaskDisabled: false }),
    layer(7, 'FRAME', { resizeToFit: true, stackMode: 'HORIZONTAL', frameMaskDisabled: false }),
    layer(8, 'FRAME', { frameMaskDisabled: false })
  )
  const { nodes } = await roundtrip(s)
  expect(nodes.slice(-3).map((n) => [n.type, n.frameMaskDisabled])).toEqual([
    ['GROUP', true],
    ['FRAME', true],
    ['FRAME', false]
  ])
})
test('project linear sizing, including explicit reset and absent overrides, mode distances and transition milliseconds', async () => {
  const s = doc()
  s.nodeChanges.push(
    layer(6, 'SYMBOL', {
      stackMode: 'VERTICAL',
      stackPrimaryAlignItems: 'SPACE_BETWEEN',
      stackReverseZIndex: true,
      stackHorizontalPadding: 10,
      stackPaddingRight: 5,
      stackChildPrimaryGrow: 1,
      stackChildAlignSelf: 'STRETCH',
      bordersTakeSpace: false,
      prototypeInteractions: [
        {
          id: g(22),
          event: { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 0.005 },
          actions: [
            { transitionDuration: 0.185, transitionNodeID: g(3), connectionType: 'INTERNAL_NODE' }
          ]
        }
      ]
    }),
    layer(7, 'INSTANCE', {
      symbolData: {
        symbolID: g(6),
        symbolOverrides: [
          {
            guidPath: { guids: [g(6)] },
            stackChildPrimaryGrow: 0,
            stackPositioning: 'AUTO',
            opacity: 0
          }
        ]
      }
    })
  )
  const { nodes } = await roundtrip(s)
  expect(nodes[5]).toMatchObject({
    stackPrimarySizing: 'RESIZE_TO_FIT',
    stackCounterSizing: 'FIXED',
    stackPaddingLeft: 10,
    stackPaddingRight: 5,
    stackPrimaryAlignItems: 'SPACE_EVENLY',
    stackChildPrimarySizing: 'RESIZE_TO_FIT',
    stackChildCounterSizing: 'RESIZE_TO_FIT',
    autoLayoutIncludeBorders: false,
    autoLayoutItemReverseDraw: true
  })
  expect(nodes[5].prototypeInteractions[0]).toMatchObject({
    event: { transitionTimeout: 5 },
    actions: [{ transitionDuration: 185, transitionNodeID: g(3) }]
  })
  expect(nodes[6].symbolData.symbolOverrides[0]).toEqual({
    guidPath: { guids: [g(6)] },
    stackChildPrimarySizing: 'FIXED',
    autoLayoutAbsolutePos: false,
    opacity: 0
  })
})
test('grid track order and sizing are by identity, not order in the sizing map', async () => {
  const s = doc()
  s.nodeChanges.push(
    layer(6, 'FRAME', {
      stackMode: 'GRID',
      gridColumns: {
        entries: [
          { id: g(18), position: 'b' },
          { id: g(15), position: 'a' }
        ]
      },
      gridColumnsSizing: {
        entries: ['HUG', 'FLEX'].map((type, i) => ({
          id: g(i ? 15 : 18),
          trackSize: { minSizing: { type, value: 1 }, maxSizing: { type, value: 1 } }
        }))
      },
      stackSpacing: 99,
      gridColumnGap: 16,
      gridRowGap: 4
    })
  )
  const { nodes } = await roundtrip(s)
  expect(nodes[5].gridColumns).toEqual([g(15), g(18)])
  expect(nodes[5].gridColumnsSizing).toEqual([
    { id: g(15), type: 'FLEX', value: 1 },
    { id: g(18), type: 'HUG', value: 1 }
  ])
  expect([nodes[5].stackSpacing, nodes[5].stackCounterSpacing]).toEqual([16, 4])
})
test('map actual network regions to paints by style ID, including empty and reused fills', async () => {
  const s = doc()
  const regions = [1, 2, 3, 4].map(() => ({ windingRule: 'NONZERO', loops: [] }))
  s.blobs.push(
    encodeVectorNetworkBlob({ vertices: [], segments: [], regions }, undefined, [0, 2, 1, 2])
  )
  const table = [
    { styleID: 1, fillPaints: [paint] },
    { styleID: 2, fillPaints: [] },
    { styleID: 3, cornerRadius: 5, cornerSmoothing: 0, strokeCapSize: { units: 'RAW', value: 0 } }
  ]
  s.nodeChanges.push(
    layer(6, 'VECTOR', { vectorData: { vectorNetworkBlob: 1, styleOverrideTable: table } })
  )
  const { nodes } = await roundtrip(s)
  expect(nodes[5].vectorPaints).toEqual([
    { regionId: 1, paints: [] },
    { regionId: 2, paints: [nodes[1].fillPaints[0]] },
    { regionId: 3, paints: [] }
  ])
  expect(nodes[5].vectorData.styleOverrideTable).toEqual([{ styleID: 3, cornerRadius: 5 }])
  table[2].cornerSmoothing = 0.5
  expect(() => project(s, addresses(s.nodeChanges))).toThrow(/cornerSmoothing/)
})
test('only the exact generated default defers both slot and visibility bindings to its placed frame', () => {
  const s = doc(),
    frame = layer(6, 'INSTANCE', { symbolData: { symbolID: g(7) } }),
    helper = layer(7, 'SYMBOL')
  const inputs = ['VISIBLE', 'SLOT_CONTENT_ID'].map((variableField, i) => ({
    variableField,
    variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: g(i + 13) } } }
  }))
  helper.parameterConsumptionMap = {
    entries: [
      ...inputs,
      {
        variableField: 'STACK_SPACING',
        variableData: { dataType: 'FLOAT', value: { floatValue: 12 } }
      }
    ]
  }
  frame.parameterConsumptionMap = structuredClone(helper.parameterConsumptionMap)
  frame.componentPropRefs = [
    { componentPropNodeField: 'VISIBLE', defID: g(13) },
    { componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID', defID: g(14) }
  ]
  s.nodeChanges.push(frame, helper)
  const paths = { address: (r) => r.guidPath.guids },
    mappings = [
      { kind: 'default', sourceSlotGuid: g(6), generatedComponentGuid: g(7), defID: g(14) }
    ]
  expect(() => project(s, paths)).toThrow(/unmatched-binding/)
  const { archive } = project(s, paths, { mappings })
  const [placed, master] = archive.message.pixsoNodes.slice(-2)
  expect(placed.componentPropRef).toEqual(frame.componentPropRefs)
  expect(master.componentPropRef).toBeUndefined()
  expect(master.variableConsumptionMap.entries).toEqual([helper.parameterConsumptionMap.entries[2]])
  helper.parameterConsumptionMap.entries[0].variableData.value.propRefValue.defId = g(55)
  expect(() => project(s, paths, { mappings })).toThrow(/unmatched-binding/)
})
test('never silently truncate a uint64 seed to the signed 32-bit target field', () => {
  const s = doc()
  s.nodeChanges[3].strokeSeed = (1n << 53n) + 107n
  const paths = addresses(s.nodeChanges)
  expect(() => project(s, paths)).toThrow(/Unrepresented/)
  const { archive, audit } = project(s, paths, { diagnostic: true })
  expect(archive.message.pixsoNodes[2].strokeSeed).toBe(107)
  expect(audit.limitations['stroke-seed-high-bits']).toBe(1)
  expect(s.nodeChanges[3].strokeSeed).toBe((1n << 53n) + 107n)
})
test('inactive GRID gaps do not replace active linear spacing or duplicate its variable', async () => {
  const s = doc()
  const alias = (i) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'FLOAT',
    value: { alias: { guid: g(i) } }
  })
  const entry = (variableField, i) => ({ variableField, variableData: alias(i) })
  const base = {
    stackMode: 'VERTICAL',
    gridColumnGap: 16,
    stackSpacing: 8,
    variableConsumptionMap: { entries: [entry('STACK_SPACING', 20), entry('GRID_COLUMN_GAP', 21)] }
  }
  s.nodeChanges.push(
    layer(6, 'FRAME', base),
    layer(7, 'FRAME', { ...base, stackMode: 'GRID' }),
    layer(8, 'FRAME', {
      ...base,
      stackMode: 'GRID',
      variableConsumptionMap: {
        entries: [entry('GRID_COLUMN_GAP', 21), entry('STACK_SPACING', 21)]
      }
    })
  )
  expect(() => project(s, addresses(s.nodeChanges))).toThrow(/Unrepresented fields/)
  const { archive, audit } = project(s, addresses(s.nodeChanges), { diagnostic: true })
  const linear = archive.message.pixsoNodes[5],
    grids = archive.message.pixsoNodes.slice(6)
  expect(linear.stackSpacing).toBe(8)
  expect(linear.variableConsumptionMap.entries).toEqual([entry('STACK_SPACING', 20)])
  for (const row of grids) {
    expect(row.stackSpacing).toBe(16)
    expect(row.variableConsumptionMap.entries).toEqual([entry('STACK_SPACING', 21)])
  }
  expect(audit.mapped['grid-column-gap-precedes-legacy-spacing']).toBe(2)
  expect(audit.limitations['inactive-grid-binding']).toBe(1)
  expect(audit.limitations['inactive-linear-binding']).toBe(1)
  expect(audit.examples).toMatchObject({
    'inactive-grid-binding': '0:6',
    'inactive-linear-binding': '0:7'
  })
})
test('review reports nested and source-field errors in projection order with the owning GUID', () => {
  const s = doc()
  s.nodeChanges[2].derivedTextData.glyphs[0].rotation = 1
  s.nodeChanges[2].unavailable = true
  s.nodeChanges[2].textAlignHorizontal = 'NEW_UNKNOWN'
  s.nodeChanges[3].unavailable = false
  const paths = addresses(s.nodeChanges)
  expect(() => project(s, paths, { diagnostic: true })).toThrow('Glyph.rotation at 0:2')
  const result = project(s, paths, { review: true })
  expect(Object.keys(result)).toEqual(['audit'])
  expect(Object.entries(result.audit.errors)).toEqual([
    ['Glyph.rotation', 1],
    ['PixsoNode.unavailable', 2],
    ['Align=NEW_UNKNOWN', 1]
  ])
  expect(result.audit.examples).toMatchObject({
    'Glyph.rotation': '0:2',
    'PixsoNode.unavailable': '0:2',
    'Align=NEW_UNKNOWN': '0:2'
  })
})
for (const [what, edit] of [
  [
    'foreign style revision',
    (s) => {
      s.nodeChanges[2].styleIdForFill = { assetRef: { key: 'one', version: 'stale' } }
    }
  ],
  [
    'duplicate style revision',
    (s) => {
      s.nodeChanges[5].version = assetRef.version
    }
  ],
  [
    'wrong media digest',
    (s) => {
      s.images[0][0] = '0'.repeat(40)
    }
  ],
  [
    'absent outline',
    (s) => {
      s.blobs = []
    }
  ],
  [
    'conflicting old and new names',
    (s) => {
      s.nodeChanges[2].inheritFillStyleID = g(5)
    }
  ],
  [
    'unrecognized enum',
    (s) => {
      s.nodeChanges[2].textAlignHorizontal = 'NEW_UNKNOWN'
    }
  ],
  [
    'unrepresented field',
    (s) => {
      s.nodeChanges[2].unavailable = 'must not disappear'
    }
  ],
  [
    'unsupported transform',
    (s) => {
      s.nodeChanges[2].derivedTextData.glyphs[0].rotation = 1
    }
  ]
])
  test(`reject ${what} before returning any archive`, () => {
    const s = doc()
    edit(s)
    const saved = structuredClone(s)
    expect(() => project(s, addresses(s.nodeChanges))).toThrow()
    expect(s).toEqual(saved)
  })
