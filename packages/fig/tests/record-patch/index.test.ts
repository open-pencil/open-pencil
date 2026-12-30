import { beforeAll, describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { parseFigBuffer, readStreamBytes, writeFigArchive, writeFigContainer } from '#fig/index'
import {
  type FigRecordFieldPatch,
  figArchiveRecordInfo,
  figArchiveRecordPages,
  figComponentUsePages,
  figRecordPages,
  patchFigArchive,
  patchFigMessage,
  patchFigRecords
} from '#fig/record-patch/index'
import { deflateSync } from 'fflate'

import { figmaSchema } from '@open-pencil/kiwi/fig'
import {
  createNodeChangesMessage,
  encodeMessage,
  getCompiledSchema,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@open-pencil/kiwi/fig/codec'
import {
  ByteBuffer,
  compileSchema,
  type RuntimeMessage,
  type Schema
} from '@open-pencil/kiwi/schema-runtime'
import { guid } from '@open-pencil/test-support/fig/guid'

const record = (localID: number, parent: number | null, extra: Partial<NodeChange> = {}) =>
  ({
    guid: guid(localID),
    ...(parent === null ? {} : { parentIndex: { guid: guid(parent), position: `${localID}` } }),
    type: 'FRAME',
    ...extra
  }) as NodeChange

const ids = (records: readonly NodeChange[]) => records.map((change) => change.guid?.localID)

describe('patching archive records', () => {
  const archive = [
    record(0, null, { type: 'DOCUMENT' }),
    record(1, 0, { type: 'CANVAS' }),
    record(2, 1),
    record(3, 2),
    record(4, 2),
    record(5, 1)
  ]

  test('keeps untouched records and writes a changed one in its place', () => {
    const renamed = record(3, 2, { name: 'Renamed' })
    const result = patchFigRecords(archive, {
      records: [renamed],
      removed: [],
      replaceVariables: false
    })
    expect(ids(result)).toEqual([0, 1, 2, 3, 4, 5])
    expect(result[3]).toBe(renamed)
    expect(result[4]).toBe(archive[4])
  })

  test('drops the records the reader passes over for a later live one with their GUID', () => {
    const deleted = record(3, 2, { phase: 'REMOVED' })
    const result = patchFigRecords([record(3, 1), ...archive, deleted], {
      records: [],
      fields: [{ guid: guid(3), set: { name: 'Renamed' }, unset: [] }],
      removed: [],
      replaceVariables: false
    })
    expect(ids(result)).toEqual([0, 1, 2, 3, 4, 5])
    expect(result[3]).toEqual(record(3, 2, { name: 'Renamed' }))
  })

  test('merges the fields an edit changed into a record, keeping the rest of it', () => {
    const saved = record(3, 2, { name: 'Saved', opacity: 0.5, editInfo: { userId: 'a' } })
    const result = patchFigRecords([...archive.slice(0, 3), saved, ...archive.slice(4)], {
      records: [],
      fields: [{ guid: guid(3), set: { name: 'Renamed' }, unset: ['opacity'] }],
      removed: [],
      replaceVariables: false
    })
    expect(ids(result)).toEqual([0, 1, 2, 3, 4, 5])
    expect(result[3]).toEqual(record(3, 2, { name: 'Renamed', editInfo: { userId: 'a' } }))
  })

  test('renames only the property ids a record names wrongly', () => {
    const bindings = (glow: number) => ({
      componentPropRefs: [
        { defID: guid(glow), componentPropNodeField: 'VISIBLE' },
        { defID: guid(22), componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID', isDeleted: true }
      ],
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'VISIBLE',
            variableData: { value: { propRefValue: { defId: guid(glow) } }, dataType: 'PROP_REF' }
          },
          { variableField: 'VARIANT_PROPERTIES', variableData: { dataType: 'EXPRESSION' } }
        ]
      }
    })
    const [wrong, right] = [record(3, 2, bindings(10)), record(4, 2, bindings(20))]
    const ids = new Map([['1:10', guid(20)]])
    const result = patchFigRecords([...archive.slice(0, 3), wrong, right], {
      records: [],
      fields: [{ guid: guid(3), set: { opacity: 0.5 }, unset: [] }],
      propertyRenames: [
        { guid: guid(3), guidByReplacedId: ids },
        { guid: guid(4), guidByReplacedId: ids }
      ],
      removed: [],
      replaceVariables: false
    })
    expect(result[3]).toEqual(record(3, 2, { ...bindings(20), opacity: 0.5 }))
    expect(result[4]).toBe(right)
  })

  test('renames a property in the record the reader takes of two with one GUID', () => {
    const naming = (id: number) => ({ componentPropRefs: [{ defID: guid(id) }] })
    const [misplaced, current] = [record(3, 1, naming(10)), record(3, 2, naming(10))]
    const result = patchFigRecords([...archive.slice(0, 3), misplaced, current], {
      records: [],
      propertyRenames: [{ guid: guid(3), guidByReplacedId: new Map([['1:10', guid(20)]]) }],
      removed: [],
      replaceVariables: false
    })
    expect(result.slice(3)).toEqual([record(3, 2, naming(20))])
  })

  test('keeps a record whose patched fields move it out of a removed parent', () => {
    const result = patchFigRecords(archive, {
      records: [],
      fields: [
        { guid: guid(4), set: { parentIndex: { guid: guid(1), position: '9' } }, unset: [] },
        { guid: guid(3), set: { name: 'Stays below' }, unset: [] }
      ],
      removed: [guid(2)],
      replaceVariables: false
    })
    expect(ids(result)).toEqual([0, 1, 4, 5])
  })

  test('removes a record with those below it, but not one the patch moved out', () => {
    const moved = record(4, 1)
    const result = patchFigRecords(archive, {
      records: [moved],
      removed: [guid(2)],
      replaceVariables: false
    })
    expect(ids(result)).toEqual([0, 1, 4, 5])
  })

  test('writes a record moved into a new layer after that layer', () => {
    const added = record(9, 1)
    const moved = record(5, 9)
    const result = patchFigRecords(archive, {
      records: [moved, added],
      removed: [],
      replaceVariables: false
    })
    expect(ids(result)).toEqual([0, 1, 2, 3, 4, 9, 5])
  })

  test('replaces variables, keeping the places of those that remain', () => {
    const variables = [
      record(6, 1, { type: 'VARIABLE_SET' }),
      record(7, 6, { type: 'VARIABLE' }),
      record(8, 6, { type: 'VARIABLE' })
    ]
    const result = patchFigRecords([...archive, ...variables], {
      records: [
        record(7, 6, { type: 'VARIABLE', name: 'Kept' }),
        record(9, 6, { type: 'VARIABLE' })
      ],
      removed: [],
      replaceVariables: true
    })
    expect(ids(result)).toEqual([0, 1, 2, 3, 4, 5, 7, 9])
    expect(result.find((change) => change.guid?.localID === 7)?.parentIndex?.position).toBe('7')
    const added = result.find((change) => change.guid?.localID === 9)?.parentIndex?.position ?? ''
    expect(added > '7').toBe(true)
  })
})

describe('pages using components', () => {
  test('finds a nested slot use on its visible owner page', () => {
    const slot = (content: number) => [
      { defID: guid(30), varValue: { value: { slotContentIdValue: { guid: guid(content) } } } }
    ]
    const records = [
      record(1, 0, { type: 'CANVAS' }),
      record(2, 0, { type: 'CANVAS' }),
      record(3, 0, { type: 'CANVAS' }),
      record(4, 0, { type: 'CANVAS' }),
      record(10, 1, { type: 'SYMBOL' }),
      record(11, 1, { type: 'SYMBOL' }),
      record(20, 2),
      record(21, 20),
      record(22, 21, { type: 'INSTANCE', symbolData: { symbolID: guid(10) } }),
      record(23, 2),
      record(24, 23, {
        type: 'INSTANCE',
        symbolData: { symbolID: guid(11) },
        componentPropAssignments: slot(20)
      }),
      record(25, 3, {
        type: 'INSTANCE',
        symbolData: { symbolID: guid(11) },
        componentPropAssignments: slot(23)
      }),
      record(26, 4, { type: 'INSTANCE', symbolData: { symbolID: guid(11) } })
    ]
    expect(figComponentUsePages(records, ['1:10']).toSorted()).toEqual(['1:2', '1:3'])
  })

  test('follows instances through the components that nest them', () => {
    const records = [
      record(1, 0, { type: 'CANVAS' }),
      record(2, 0, { type: 'CANVAS' }),
      record(3, 0, { type: 'CANVAS' }),
      record(10, 1, { type: 'SYMBOL' }),
      record(11, 1, { type: 'SYMBOL' }),
      record(12, 11, { type: 'INSTANCE', symbolData: { symbolID: guid(10) } }),
      record(13, 2, { type: 'INSTANCE', symbolData: { symbolID: guid(11) } }),
      record(14, 3, { type: 'FRAME' })
    ]
    expect(figComponentUsePages(records, ['1:10']).toSorted()).toEqual(['1:1', '1:2'])
  })

  /**
   * `Icon` (10) and `Button` (11) on the first page; `Card` (12) on the second, or a set holding it
   * as a variant, with a swap property defaulting to `defaultId`, and a nested instance of `Icon`
   * bound to it; an instance of `Card` on the third page assigning `assigned` to the property, and
   * a frame on the fourth.
   */
  const swapPropertyRecords = (defaultId: number, assigned?: number, inSet = false) => {
    const definitions = [
      { id: guid(30), type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(defaultId) } }
    ]
    return [
      record(1, 0, { type: 'CANVAS' }),
      record(2, 0, { type: 'CANVAS' }),
      record(3, 0, { type: 'CANVAS' }),
      record(4, 0, { type: 'CANVAS' }),
      record(10, 1, { type: 'SYMBOL' }),
      record(11, 1, { type: 'SYMBOL' }),
      ...(inSet ? [record(15, 2, { type: 'FRAME', componentPropDefs: definitions })] : []),
      record(12, inSet ? 15 : 2, {
        type: 'SYMBOL',
        componentPropDefs: inSet ? [{ id: guid(31), parentPropDefId: guid(30) }] : definitions
      }),
      record(13, 12, { type: 'INSTANCE', symbolData: { symbolID: guid(10) } }),
      record(14, 3, {
        type: 'INSTANCE',
        symbolData: { symbolID: guid(12) },
        ...(assigned !== undefined && {
          componentPropAssignments: [{ defID: guid(30), value: { guidValue: guid(assigned) } }]
        })
      }),
      record(16, 4, { type: 'FRAME' })
    ] as NodeChange[]
  }

  test('follows an instance that assigns a component to a swap property', () => {
    expect(figComponentUsePages(swapPropertyRecords(10, 11), ['1:11'])).toEqual(['1:3'])
  })

  test.each([
    ['a component', false],
    ['a component set', true]
  ])('follows %s whose swap property defaults to a component to its instances', (_, inSet) => {
    expect(
      figComponentUsePages(swapPropertyRecords(11, undefined, inSet), ['1:11']).toSorted()
    ).toEqual(['1:2', '1:3'])
  })
})

describe('the page a record is on', () => {
  test('is the page above it, through its parents, whether that page is loaded or not', () => {
    const records = [
      record(0, null, { type: 'DOCUMENT' }),
      record(1, 0, { type: 'CANVAS' }),
      record(2, 1),
      record(3, 2, { type: 'TEXT' }),
      record(4, 0, { type: 'CANVAS' }),
      record(5, 4)
    ]
    expect(figRecordPages(records, ['1:3', '1:5', '1:4', '1:0', '9:9'])).toEqual([
      '1:1',
      '1:4',
      '1:4',
      undefined,
      undefined
    ])
  })
})

describe('splicing an encoded message', () => {
  beforeAll(() => initCodec())

  test('decodes as merging the decoded records would, copying untouched records as bytes', () => {
    const codec = getCompiledSchema()
    const archive = [
      record(0, null, { type: 'DOCUMENT', name: 'Document' }),
      record(1, 0, { type: 'CANVAS', name: 'Page' }),
      record(2, 1, { name: 'Frame', opacity: 0.5 }),
      record(3, 2, { name: 'Kept' }),
      record(4, 2, { name: 'Renamed' })
    ]
    const message = {
      type: 'NODE_CHANGES',
      sessionID: 0,
      ackID: 0,
      nodeChanges: archive,
      blobs: [{ bytes: new Uint8Array([1, 2]) }]
    }
    const data = codec.encodeMessage(message)
    const patch = {
      records: [record(4, 2, { name: 'Renamed again' }), record(9, 2, { name: 'Added' })],
      fields: [{ guid: guid(2), set: { name: 'Frame renamed' }, unset: ['opacity'] }],
      blobs: [new Uint8Array([3])],
      removed: [guid(3)],
      replaceVariables: false
    }
    const spliced = codec.decodeMessage(patchFigMessage(figmaSchema, data, patch)) as typeof message
    const merged = codec.decodeMessage(
      codec.encodeMessage({
        ...message,
        nodeChanges: patchFigRecords(archive, patch),
        blobs: [...message.blobs, { bytes: new Uint8Array([3]) }]
      })
    )
    expect(spliced).toEqual(merged as typeof message)
    expect(spliced.nodeChanges[2].opacity).toBeUndefined()
    expect(spliced.nodeChanges.map((change) => change.name)).toEqual([
      'Document',
      'Page',
      'Frame renamed',
      'Renamed again',
      'Added'
    ])
  })
})

describe('text an older OpenPencil bound to a property', () => {
  beforeAll(() => initCodec())

  const PROPERTY = guid(80)
  const propertyText = (resolvedDataType: string) => ({
    variableField: 'TEXT_DATA',
    variableData: {
      value: { propRefValue: { defId: PROPERTY } },
      dataType: 'PROP_REF',
      resolvedDataType
    }
  })
  const variableText = {
    variableField: 'TEXT_DATA',
    variableData: {
      value: { alias: { guid: guid(81) } },
      dataType: 'ALIAS',
      resolvedDataType: 'STRING'
    }
  }
  const variableSize = {
    variableField: 'FONT_SIZE',
    variableData: {
      value: { alias: { guid: guid(82) } },
      dataType: 'ALIAS',
      resolvedDataType: 'FLOAT'
    }
  }
  const text = (localID: number, entries: object[], extra: Partial<NodeChange> = {}) =>
    record(localID, 1, {
      type: 'TEXT',
      name: 'Caption',
      editInfo: { userId: 'a' },
      parameterConsumptionMap: { entries },
      ...extra
    })
  const saved = (nodeChanges: NodeChange[], fields: FigRecordFieldPatch[] = []) => {
    const codec = getCompiledSchema()
    const message = { type: 'NODE_CHANGES', sessionID: 0, ackID: 0 }
    const patch = { records: [], fields, blobs: [], removed: [], replaceVariables: false }
    const data = codec.encodeMessage({ ...message, nodeChanges })
    return {
      bytes: patchFigMessage(figmaSchema, data, patch),
      encoded: (expected: NodeChange[]) =>
        codec.encodeMessage({ ...message, nodeChanges: expected })
    }
  }
  const page = [record(0, null, { type: 'DOCUMENT' }), record(1, 0, { type: 'CANVAS' })]

  test.each([
    ['text', text(2, [variableSize, propertyText('STRING')])],
    ['text on a path', text(2, [variableSize, propertyText('STRING')], { type: 'TEXT_PATH' })]
  ])('takes the type Figma reads in %s no edit touched, and nothing else changes', (_, old) => {
    const { bytes, encoded } = saved([...page, old])
    const entries = [variableSize, propertyText('TEXT_DATA')]
    expect(bytes).toEqual(encoded([...page, { ...old, parameterConsumptionMap: { entries } }]))
  })

  test('takes it along with the fields an edit changed', () => {
    const { bytes, encoded } = saved(
      [...page, text(2, [propertyText('STRING')])],
      [{ guid: guid(2), set: { name: 'Renamed' }, unset: [] }]
    )
    expect(bytes).toEqual(
      encoded([...page, text(2, [propertyText('TEXT_DATA')], { name: 'Renamed' })])
    )
  })

  const withMapField = (name: string): Schema => {
    const schema = structuredClone(figmaSchema)
    schema.definitions
      .find((definition) => definition.name === 'VariableDataMap')
      ?.fields.push({
        name,
        type: 'uint',
        isArray: false,
        isDeprecated: false,
        value: 2,
        line: 0,
        column: 0
      })
    return schema
  }

  test('keeps what else the archive schema holds in the map', () => {
    const schema = withMapField('revision')
    const codec = compileSchema(schema).schema
    const message = codec.definition('Message')
    const old = text(2, [propertyText('STRING')])
    const map = { ...old.parameterConsumptionMap, revision: 7 }
    const bb = new ByteBuffer()
    codec.encode(
      message,
      {
        type: 'NODE_CHANGES',
        nodeChanges: [...page, { ...old, parameterConsumptionMap: map }]
      } as object as RuntimeMessage,
      bb
    )
    const patch = { records: [], blobs: [], removed: [], replaceVariables: false }
    const patched = patchFigMessage(schema, bb.toUint8Array(), patch)
    const written = codec.decode(message, new ByteBuffer(patched)) as { nodeChanges: NodeChange[] }
    expect<object | undefined>(written.nodeChanges[2].parameterConsumptionMap).toEqual({
      entries: text(2, [propertyText('TEXT_DATA')]).parameterConsumptionMap?.entries,
      revision: 7
    })
  })

  test('leaves the bindings Figma saves as they are', () => {
    const records = [...page, text(2, [propertyText('TEXT_DATA')]), text(3, [variableText])]
    const { bytes, encoded } = saved(records)
    expect(bytes).toEqual(encoded(records))
  })
})

test('an archive finds the page of the record it reads, past a deleted one with its GUID', async () => {
  const archive = await figArchiveOf([
    record(0, null, { type: 'DOCUMENT' }),
    record(1, 0, { type: 'CANVAS' }),
    record(2, 0, { type: 'CANVAS' }),
    record(3, 2),
    record(3, 1),
    record(3, 2, { phase: 'REMOVED' })
  ])
  expect(figArchiveRecordPages(archive, ['1:3'])).toEqual(['1:1'])
})

describe('writing the patched archive', () => {
  const PATCH = { records: [], blobs: [], removed: [], replaceVariables: false }
  const IMAGE = new Uint8Array(64 * 1024).map((_, index) => index % 251)
  const input = {
    thumbnailPNG: new Uint8Array([1]),
    metaJSON: '{"file_name":"Patched"}',
    images: [{ name: 'images/new', data: new Uint8Array([4, 5, 6]) }]
  }
  const document = () =>
    encodeMessage(
      createNodeChangesMessage(0, 0, [
        { guid: guid(0), type: 'DOCUMENT', phase: 'CREATED', name: 'Doc' }
      ])
    )

  beforeAll(async () => {
    await initCodec()
  })

  test('passes the archive images through as views of it and adds the new ones', async () => {
    const archive = writeFigArchive({
      schemaDeflated: deflateSync(getSchemaBytes()),
      kiwiData: document(),
      thumbnailPNG: new Uint8Array(),
      metaJSON: '{}',
      images: [
        { name: 'images/kept', data: IMAGE },
        { name: 'images/new', data: new Uint8Array([7]) }
      ]
    })
    const buffer = archive.slice().buffer
    const reader = patchFigArchive(buffer, PATCH, input).getReader()
    const chunks: Uint8Array[] = []
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value)
    }
    const written = parseFigBuffer(
      await new Blob(chunks.map((chunk) => chunk.slice())).arrayBuffer()
    )

    expect(chunks.some((chunk) => chunk.buffer === buffer)).toBe(true)
    // An image the archive holds wins over a new one of the same name.
    expect(Object.fromEntries(written.images)).toEqual({ kept: IMAGE, new: new Uint8Array([7]) })
    expect(written.metaJSON).toBe(input.metaJSON)
  })

  test('writes a bare fig-kiwi file as an archive', async () => {
    const bare = writeFigContainer({
      schemaDeflated: deflateSync(getSchemaBytes()),
      dataRaw: document()
    })
    const written = parseFigBuffer(
      (await readStreamBytes(patchFigArchive(bare.slice().buffer, PATCH, input))).buffer
    )

    expect(written.nodeChanges.map((change) => change.name)).toEqual(['Doc'])
    expect(written.images).toEqual([['new', new Uint8Array([4, 5, 6])]])
  })
})

describe('what the archive tells a save', () => {
  const paint = (localID: number, extra: Partial<NodeChange>) =>
    ({
      guid: guid(localID),
      type: 'VARIABLE',
      variableResolvedType: 'PAINT',
      ...extra
    }) as NodeChange
  const info = (extra: Partial<Parameters<typeof figArchiveRecordInfo>[0]>) =>
    figArchiveRecordInfo({
      records: [],
      resources: [],
      slotContent: [],
      blobs: [],
      imageHashes: [],
      ...extra
    })

  test('names the variable records the reader leaves out, with the collection each names', () => {
    const sets = [
      { guid: guid(3), type: 'VARIABLE_SET', key: 'lib', version: '1' },
      { guid: guid(4), type: 'VARIABLE_SET', key: 'lib', version: '2' }
    ] as NodeChange[]
    const byGuid = paint(5, { variableSetID: { guid: guid(3) } })
    const byParent = paint(6, { parentIndex: { guid: guid(4), position: '0' } })
    const byVersion = paint(7, { variableSetID: { assetRef: { key: 'lib', version: '2' } } })
    const unknown = paint(8, { variableSetID: { assetRef: { key: 'other', version: '1' } } })
    const color = { guid: guid(9), type: 'VARIABLE', variableResolvedType: 'COLOR' } as NodeChange
    const { unreadVariables } = info({
      resources: [...sets, byGuid, byParent, byVersion, unknown, color]
    })
    expect(unreadVariables).toEqual([
      { record: byGuid, collectionId: '1:3' },
      { record: byParent, collectionId: '1:4' },
      { record: byVersion, collectionId: '1:4' },
      { record: unknown }
    ])
  })

  test('hands over slot content with the blobs it cites, numbered from the first', () => {
    const geometry = (index: number) => [{ windingRule: 'NONZERO', commandsBlob: index }]
    const frame = record(10, 1, { fillGeometry: geometry(4) } as Partial<NodeChange>)
    const child = record(11, 10, {
      fillGeometry: geometry(2),
      strokeGeometry: geometry(4),
      fillPaints: [{ type: 'IMAGE', image: { dataBlob: 3 } }]
    } as Partial<NodeChange>)
    const blobs = [0, 1, 2, 3, 4].map((value) => new Uint8Array([value]))
    const { slotContent } = info({ slotContent: [frame, child], blobs })
    expect(slotContent.blobs).toEqual([4, 2, 3].map((value) => new Uint8Array([value])))
    expect(slotContent.records).toEqual([
      { ...frame, fillGeometry: geometry(0) },
      {
        ...child,
        fillGeometry: geometry(1),
        strokeGeometry: geometry(0),
        fillPaints: [{ type: 'IMAGE', image: { dataBlob: 2 } }]
      } as NodeChange
    ])
  })
})
