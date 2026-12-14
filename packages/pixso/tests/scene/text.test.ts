import { expect, test } from 'bun:test'

import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { geometryBlobBounds } from '@open-pencil/scene-graph/geometry'

import { canvas, graphOf, guid, layer, size } from './fixture'

// A Pixso triangle above the baseline (negative Y), in ems.
const ink = encodePathCommandsBlob([
  { type: 'M', x: 0, y: 0 },
  { type: 'L', x: 0.25, y: 0.75 },
  { type: 'L', x: 0.5, y: 0 },
  { type: 'Z' }
])
const glyph = (firstCharacter: number, x: number, blobIndex = 0, advance = 0.5) => ({
  firstCharacter,
  position: { x, y: 15 },
  blobIndex,
  fontSize: 16,
  advance
})
const blobs = [{ bytes: ink }, { bytes: new Uint8Array() }]

test('maps saved glyphs into font space, keeps spaces and UTF-16 clusters, and discards them on edit', () => {
  const data = {
    characters: 'A 𝔅A',
    glyphs: [glyph(0, 0), glyph(1, 8, 1, 0.25), glyph(2, 12), glyph(4, 20)],
    baselines: [{ width: 28, endCharacter: 5 }],
    characterStyleIDs: [0, 0, 1, 1, 0],
    styleOverrideTable: [{ styleID: 1, textDecoration: 'UNDERLINE' }]
  }
  const label = layer(2, 'TEXT', 1, { size, fontSize: 16, textData: data })
  const { graph, nodeIds } = graphOf([canvas, label], blobs)
  const node = graph.getNode(nodeIds.get('0:2') ?? '')
  if (!node) throw new Error('Missing label')
  expect(node).toMatchObject({ type: 'TEXT', text: 'A 𝔅A', styleRuns: [{ start: 2, length: 2 }] })
  const glyphs = node.derivedTextGlyphs ?? []
  expect(glyphs.map((g) => [g.firstCharacter, g.x, g.y, g.fontSize, g.advance])).toEqual([
    [0, 0, 15, 16, 8],
    [1, 8, 15, 16, 4],
    [2, 12, 15, 16, 8],
    [4, 20, 15, 16, 8]
  ])
  expect(geometryBlobBounds(glyphs)).toEqual({ x: 0, y: 0, width: 0.5, height: 0.75 })
  expect(glyphs[1].commandsBlob).toEqual(Uint8Array.of(0))
  expect(glyphs[0].commandsBlob).toBe(glyphs[3].commandsBlob)
  expect(geometryBlobBounds([{ commandsBlob: ink }])?.y).toBe(-0.75)
  graph.updateNode(node.id, { opacity: 0.5 })
  expect(graph.getNode(node.id)?.derivedTextGlyphs).toBe(glyphs)
  graph.updateNode(node.id, { text: 'C 𝔅A' })
  expect(graph.getNode(node.id)?.derivedTextGlyphs).toBeNull()
  expect(graph.getNode(node.id)?.derivedLayout).toBeNull()
})

test('keeps numeric variants and paragraph distances, including a placed reset to normal', () => {
  const master = layer(2, 'SYMBOL', 1, { size })
  const label = layer(3, 'TEXT', 2, {
    size,
    textData: { characters: '1', glyphs: [glyph(0, 0)] },
    fontVariantNumericFigure: 'LINING',
    fontVariantNumericSpacing: 'TABULAR',
    paragraphIndent: 12,
    paragraphSpacing: 4.5
  })
  const place = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [{ guidPath: { guids: [guid(3)] }, ...patch }]
      }
    })
  const reset = place(4, {
    fontVariantNumericFigure: 'NORMAL',
    fontVariantNumericSpacing: 'NORMAL',
    paragraphIndent: 0,
    paragraphSpacing: 0
  })
  const changed = place(5, {
    fontVariantNumericFigure: 'OLDSTYLE',
    fontVariantNumericSpacing: 'PROPORTIONAL'
  })
  const unknown = place(6, { fontVariantNumericSpacing: 64 })
  const { graph, nodeIds, diagnostics } = graphOf(
    [canvas, master, label, reset, changed, unknown],
    blobs
  )
  const child = (key: string) => graph.getChildren(nodeIds.get(key) ?? '')[0]
  expect(child('0:2')).toMatchObject({
    fontFeatures: [
      { tag: 'LNUM', enabled: true },
      { tag: 'TNUM', enabled: true }
    ],
    paragraphIndent: 12,
    paragraphSpacing: 4.5
  })
  expect(child('0:2').derivedTextGlyphs).toHaveLength(1)
  expect(child('0:4')).toMatchObject({
    fontFeatures: [],
    paragraphIndent: 0,
    paragraphSpacing: 0,
    derivedTextGlyphs: null
  })
  expect(child('0:5').fontFeatures).toEqual([
    { tag: 'ONUM', enabled: true },
    { tag: 'PNUM', enabled: true }
  ])
  expect(child('0:5').derivedTextGlyphs).toBeNull()
  expect(child('0:6').fontFeatures).toEqual([{ tag: 'LNUM', enabled: true }])
  expect(diagnostics.some((d) => d.kind === 'unsupported-numeric-variant')).toBe(true)
})

test('a placed text box survives a missing outline but a dirty layout is not reused', () => {
  const clean = layer(2, 'TEXT', 1, {
    size,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textData: { characters: 'AB' }
  })
  const dirty = layer(3, 'TEXT', 1, {
    size,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textData: { characters: 'AB', isDirty: true }
  })
  const { graph, nodeIds } = graphOf([canvas, clean, dirty])
  const label = graph.getNode(nodeIds.get('0:2') ?? '')
  if (!label) throw new Error('Missing label')
  expect(label.derivedLayout).toEqual({ width: size.x, height: size.y })
  expect(graph.getNode(nodeIds.get('0:3') ?? '')?.derivedLayout).toBeNull()
  graph.updateNode(label.id, { text: 'edited' })
  expect(graph.getNode(label.id)?.derivedLayout).toBeNull()
})

test('reads pixel advances independently of em advances, including scalar-indexed symbols', () => {
  const label = (id: number, advance: number) =>
    layer(id, 'TEXT', 1, {
      size,
      fontSize: 16,
      textData: {
        characters: '𝔅A',
        glyphs: [glyph(0, 1, 0, advance), glyph(1, 9, 0, advance)],
        baselines: [{ width: 16, endCharacter: 2 }]
      }
    })
  const { graph, nodeIds } = graphOf([canvas, label(2, 8), label(3, 0.5)], blobs)
  for (const id of [2, 3]) {
    const node = graph.getNode(nodeIds.get(`0:${id}`) ?? '')
    expect(node?.derivedTextGlyphs?.map((g) => [g.firstCharacter, g.advance])).toEqual([
      [0, 8],
      [2, 8]
    ])
  }
})

test('rejects a partial, malformed, dirty or misplaced glyph run as a whole', () => {
  const good = glyph(0, 0)
  const invalid: RuntimeMessage[] = [
    { glyphs: [good] },
    { glyphs: [good, glyph(1, 8, 1)] },
    { glyphs: [good, glyph(1, 8, 2)] },
    { glyphs: [good, glyph(1, 8, 3)] },
    { glyphs: [good, glyph(1, Number.NaN)] },
    { glyphs: [good, glyph(2, 8)] },
    { glyphs: [good, glyph(1, 8)], isDirty: true },
    { glyphs: [good, glyph(1, 8)], truncationStartIndex: 1 }
  ]
  const labels = invalid.map((data, i) =>
    layer(i + 2, 'TEXT', 1, {
      fontSize: 16,
      textData: { characters: 'AB', ...data }
    })
  )
  const { graph, diagnostics } = graphOf(
    [canvas, ...labels],
    [...blobs, { bytes: ink.slice(0, -2) }]
  )
  for (const node of graph.getChildren(graph.getPages()[0].id)) {
    expect(node.text).toBe('AB')
    expect(node.derivedTextGlyphs).toBeNull()
  }
  expect(
    diagnostics.filter((d) => d.kind.startsWith('text-glyph')).reduce((n, d) => n + d.count, 0)
  ).toBe(invalid.length)
})

test('recognizes a different horizontal bearing without accepting a change of shape', () => {
  const triangle = (bearing: number, tip = 0.25, height = 0.75) => ({
    bytes: encodePathCommandsBlob([
      { type: 'M', x: bearing, y: 0 },
      { type: 'L', x: bearing + tip, y: height },
      { type: 'L', x: bearing + 0.5, y: 0 },
      { type: 'Z' }
    ])
  })
  const base = (id: number, characters: string, blobIndex: number) =>
    layer(id, 'TEXT', 2, {
      size,
      textData: { characters, glyphs: [glyph(0, 0, blobIndex)] }
    })
  const placed = (id: number, index: number) =>
    layer(id, 'INSTANCE', 1, {
      symbolData: { symbolID: guid(2) },
      derivedSymbolData: [
        {
          guidPath: { guids: [guid(3)] },
          textData: { characters: '', glyphs: [glyph(0, 4, index)] }
        }
      ]
    })
  const layers = [
    canvas,
    layer(2, 'SYMBOL', 1, { size }),
    base(3, 'A', 0),
    placed(4, 1),
    placed(5, 2),
    placed(6, 3)
  ]
  const paths = [
    triangle(0),
    triangle(0.03),
    triangle(0.03, 0.27),
    triangle(0.03, 0.25, 0.8),
    triangle(0.05)
  ]
  function outline(doc: ReturnType<typeof graphOf>, id: number) {
    const [label] = doc.graph.getChildren(doc.nodeIds.get(`0:${id}`) ?? '')
    return label.derivedTextGlyphs
  }
  const doc = graphOf(layers, paths)
  const borrowed = outline(doc, 4)
  expect(borrowed?.[0].x).toBe(4)
  expect(geometryBlobBounds(borrowed ?? [])?.x).toBeCloseTo(0.03)
  expect(outline(doc, 5)).toBeNull()
  expect(outline(doc, 6)).toBeNull()
  // Two letters already have the same silhouette: a new index is ambiguous.
  const ambiguous = graphOf([...layers, base(7, 'B', 4)], paths)
  expect(outline(ambiguous, 4)).toBeNull()
})

test('an anonymous nested layout needs matching outlines, not just the same character count', () => {
  const prop = guid(21)
  const master = layer(2, 'SYMBOL', 1, {
    size,
    componentPropDef: [{ id: prop, type: 'TEXT', initialValue: { textValue: { characters: 'A' } } }]
  })
  const label = layer(3, 'TEXT', 2, {
    size,
    fontSize: 16,
    textData: { characters: 'A', glyphs: [glyph(0, 1)] },
    componentPropRef: [{ defID: prop, componentPropNodeField: 'TEXT_DATA' }]
  })
  const outer = layer(4, 'SYMBOL', 1, { size })
  const inner = layer(5, 'INSTANCE', 4, { size, symbolData: { symbolID: guid(2) } })
  const copy = (id: number, characters: string, cache?: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(4),
        symbolOverrides: [
          {
            guidPath: { guids: [guid(5)] },
            componentPropAssignment: [{ defID: prop, value: { textValue: { characters } } }]
          }
        ]
      },
      derivedSymbolData: cache
        ? [{ guidPath: { guids: [guid(5), guid(3)] }, textData: cache, visible: false }]
        : []
    })
  const layout = {
    characters: '',
    glyphs: [glyph(0, 6)],
    baselines: [{ width: 8, endCharacter: 1 }]
  }
  const { graph, nodeIds } = graphOf(
    [
      canvas,
      master,
      label,
      outer,
      inner,
      copy(6, 'A', layout),
      copy(7, 'B', layout),
      copy(8, 'B'),
      copy(9, '', layout),
      copy(10, 'A', { ...layout, characters: 'X' }),
      copy(11, 'B', { ...layout, characters: 'B' })
    ],
    blobs
  )
  const text = (id: number) =>
    graph.getChildren(graph.getChildren(nodeIds.get(`0:${id}`) ?? '')[0].id)[0]
  expect(text(6)).toMatchObject({ text: 'A', visible: true, derivedTextGlyphs: [{ x: 6 }] })
  expect(text(7)).toMatchObject({ text: 'B', derivedTextGlyphs: null })
  expect(text(8)).toMatchObject({ text: 'B', derivedTextGlyphs: null })
  expect(text(9)).toMatchObject({ text: '', derivedTextGlyphs: null })
  expect(text(10)).toMatchObject({ text: 'A', derivedTextGlyphs: null })
  expect(text(11)).toMatchObject({ text: 'B', derivedTextGlyphs: [{ x: 6 }] })
  expect(graph.getNode(nodeIds.get('0:3') ?? '')?.derivedTextGlyphs?.[0].x).toBe(1)
})

test('preserves a layer URL across base and styled ranges while allowing a range URL to take precedence', () => {
  const parent = 'https://example.test/docs'
  const local = 'https://example.test/section'
  const label = layer(2, 'TEXT', 1, {
    hyperlink: { url: parent },
    textData: {
      characters: 'ABC',
      characterStyleIDs: [0, 1, 2],
      styleOverrideTable: [
        { styleID: 1, fontSize: 24 },
        { styleID: 2, hyperlink: { url: local } }
      ]
    }
  })
  const unsafe = layer(3, 'TEXT', 1, {
    hyperlink: { url: 'file:///synthetic-fixture' },
    textData: { characters: 'D' }
  })
  const broken = layer(4, 'TEXT', 1, {
    hyperlink: { guid: guid(99) },
    textData: { characters: 'E' }
  })
  const doc = graphOf([canvas, label, unsafe, broken])
  const get = (id: number) => doc.graph.getNode(doc.nodeIds.get(`0:${id}`) ?? '')?.styleRuns
  expect(get(2)).toEqual([
    { start: 0, length: 1, style: { hyperlink: { type: 'URL', value: parent } } },
    { start: 1, length: 1, style: { fontSize: 24, hyperlink: { type: 'URL', value: parent } } },
    { start: 2, length: 1, style: { hyperlink: { type: 'URL', value: local } } }
  ])
  expect(get(3)).toEqual([])
  expect(get(4)).toEqual([])
  expect(doc.diagnostics).toContainEqual({
    kind: 'unsupported-text-link',
    count: 1,
    examples: ['0:3']
  })
  expect(doc.diagnostics).toContainEqual({
    kind: 'unresolved-text-link-target',
    count: 1,
    examples: ['0:4']
  })
})

test('reports conflicting text style rows and falls back without affecting other ranges', () => {
  const url = 'https://example.test/docs'
  const label = layer(2, 'TEXT', 1, {
    hyperlink: { url },
    textData: {
      characters: 'ABCD',
      characterStyleIDs: [1, 2, 0, 1],
      styleOverrideTable: [
        { styleID: 1, fontSize: 24 },
        { styleID: 1, fontSize: 28 },
        { styleID: 1, fontSize: 24 },
        { styleID: 2, fontSize: 32 },
        { styleID: 2, fontSize: 32 },
        { styleID: 0, fontSize: 48 }
      ]
    }
  })
  const { graph, nodeIds, diagnostics } = graphOf([canvas, label])
  const hyperlink = { type: 'URL', value: url } as const
  expect(graph.getNode(nodeIds.get('0:2') ?? '')?.styleRuns).toEqual([
    { start: 0, length: 1, style: { hyperlink } },
    { start: 1, length: 1, style: { fontSize: 32, hyperlink } },
    { start: 2, length: 1, style: { hyperlink } },
    { start: 3, length: 1, style: { hyperlink } }
  ])
  expect(diagnostics).toEqual([{ kind: 'ambiguous-text-style-id', count: 1, examples: ['0:2'] }])
})

test('a linked text style wins over saved defaults, not explicit overrides or local runs', () => {
  const regular = { family: 'Fixture', style: 'Regular' }
  const bold = { family: 'Fixture', style: 'Text DemiBold' }
  const style = layer(8, 'TEXT', 0, {
    styleType: 'TEXT',
    fontName: bold,
    fontSize: 18,
    lineHeight: { value: 22, units: 'PIXELS' },
    letterSpacing: { value: 0.02, units: 'PERCENT' },
    textDecoration: 'UNDERLINE',
    textData: { fontMetaData: [{ key: bold, fontWeight: 600, fontStyle: 'NORMAL' }] }
  })
  const saved = {
    fontName: regular,
    fontSize: 16,
    lineHeight: { value: 20, units: 'PIXELS' },
    letterSpacing: { value: 0, units: 'PIXELS' },
    textDecoration: 'NONE'
  }
  const data = {
    characters: 'ABC',
    characterStyleIDs: [0, 1, 0],
    styleOverrideTable: [{ styleID: 1, fontName: regular }]
  }
  const base = layer(9, 'TEXT', 1, { ...saved, inheritTextStyleID: guid(8), textData: data })
  const master = layer(2, 'SYMBOL', 1, { size })
  const label = layer(3, 'TEXT', 2, { ...saved, size, textData: data })
  const copy = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [{ guidPath: { guids: [guid(3)] }, inheritTextStyleID: guid(8), ...patch }]
      }
    })
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    master,
    label,
    copy(4, saved),
    copy(5, { ...saved, isOverrideOverTextStyle: true }),
    copy(6, { isOverrideOverTextStyle: true, textDecoration: 'NONE' }),
    copy(7, { inheritTextStyleID: guid(100) }),
    base,
    style
  ])
  const child = (id: number) => graph.getChildren(nodeIds.get(`0:${id}`) ?? '')[0]
  const inherited = {
    fontFamily: 'Fixture',
    fontStyle: 'Text DemiBold',
    fontWeight: 600,
    fontSize: 18,
    lineHeight: { unit: 'PIXELS', value: 22 },
    letterSpacing: { unit: 'PERCENT', value: 2 },
    textDecoration: 'UNDERLINE',
    styleRuns: [{ start: 1, length: 1, style: { fontWeight: 400 } }]
  }
  expect(graph.getNode(nodeIds.get('0:9') ?? '')).toMatchObject(inherited)
  expect(child(4)).toMatchObject(inherited)
  expect(child(5)).toMatchObject({
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 16,
    textDecoration: 'NONE'
  })
  expect(child(6)).toMatchObject({ ...inherited, textDecoration: 'NONE' })
  expect(child(7)).toMatchObject({ fontStyle: 'Regular', fontSize: 16 })
  expect(child(2)).toMatchObject({ fontStyle: 'Regular', fontWeight: 400, fontSize: 16 })
  expect(diagnostics).toContainEqual({
    kind: 'instance-text-style-unresolved',
    count: 1,
    examples: ['0:7']
  })
  expect(base.fontName).toEqual(regular)
})

test('changing face or width without a fresh layout invalidates the borrowed outlines', () => {
  const style = layer(8, 'TEXT', 0, {
    styleType: 'TEXT',
    fontName: { family: 'Fixture', style: 'Bold' }
  })
  const master = layer(2, 'SYMBOL', 1, { size })
  const label = layer(3, 'TEXT', 2, {
    size,
    fontName: { family: 'Fixture', style: 'Regular' },
    fontSize: 16,
    textData: { characters: 'A', glyphs: [glyph(0, 0)] }
  })
  const copy = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [{ guidPath: { guids: [guid(3)] }, ...patch }]
      }
    })
  const { graph, nodeIds } = graphOf(
    [
      canvas,
      master,
      label,
      style,
      copy(4, { inheritTextStyleID: guid(8) }),
      copy(5, { size: { ...size, x: 64 } }),
      copy(6, { opacity: 0.5 })
    ],
    blobs
  )
  const child = (id: number) => graph.getChildren(nodeIds.get(`0:${id}`) ?? '')[0]
  expect(child(4)).toMatchObject({ fontWeight: 700, derivedTextGlyphs: null })
  expect(child(5).derivedTextGlyphs).toBeNull()
  expect(child(6).derivedTextGlyphs).toHaveLength(1)
})

test('changing a text style replaces a cached decoration but preserves a direct style override', () => {
  const plain = layer(8, 'TEXT', 0, { styleType: 'TEXT', fontSize: 16 })
  const master = layer(2, 'SYMBOL', 1, { size })
  const label = layer(3, 'TEXT', 2, {
    textData: { characters: 'Label' },
    textDecoration: 'UNDERLINE'
  })
  const patch = {
    guidPath: { guids: [guid(3)] },
    inheritTextStyleID: guid(8),
    textDecoration: 'UNDERLINE'
  }
  const copy = (id: number, patch: RuntimeMessage) =>
    layer(id, 'INSTANCE', 1, {
      size,
      symbolData: { symbolID: guid(2), symbolOverrides: [patch] }
    })
  const doc = graphOf([
    canvas,
    plain,
    master,
    label,
    copy(4, patch),
    copy(5, { ...patch, isOverrideOverTextStyle: true }),
    layer(9, 'TEXT', 0, { styleType: 'TEXT', fontSize: 16, isSoftDeleted: true }),
    copy(6, { guidPath: patch.guidPath, inheritTextStyleID: guid(9) }),
    copy(7, {
      ...patch,
      inheritTextStyleID: guid(9),
      isOverrideOverTextStyle: true,
      textDecoration: 'STRIKETHROUGH'
    })
  ])
  const decoration = (id: number) =>
    doc.graph.getChildren(doc.nodeIds.get(`0:${id}`) ?? '')[0]?.textDecoration
  expect(decoration(4)).toBe('NONE')
  expect(decoration(5)).toBe('UNDERLINE')
  expect(decoration(6)).toBe('UNDERLINE')
  expect(decoration(7)).toBe('STRIKETHROUGH')
})
