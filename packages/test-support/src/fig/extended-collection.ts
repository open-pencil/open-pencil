import { deflateSync } from 'fflate'

import { writeFigArchive } from '@open-pencil/fig'
import {
  getCompiledSchema,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@open-pencil/kiwi/fig/codec'

import { guid } from './guid'

/** `Brand` extends the library collection `Theme` and gives its `Size`, 8 there, the value 24. */
export function extendedCollectionRecords(): NodeChange[] {
  const root = guid(0, 0)
  const page = guid(1, 0)
  return [
    { guid: root, type: 'DOCUMENT', name: 'Document', phase: 'CREATED' },
    {
      guid: page,
      type: 'CANVAS',
      name: 'Page 1',
      phase: 'CREATED',
      parentIndex: { guid: root, position: '!' }
    },
    {
      guid: guid(3),
      type: 'VARIABLE_SET',
      name: 'Theme',
      phase: 'CREATED',
      parentIndex: { guid: page, position: '!' },
      key: 'theme',
      version: '1',
      variableSetModes: [{ id: guid(10), name: 'Light' }]
    },
    {
      guid: guid(4),
      type: 'VARIABLE',
      name: 'Size',
      phase: 'CREATED',
      parentIndex: { guid: page, position: '"' },
      key: 'size',
      version: '1',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: [
          { modeID: guid(10), variableData: { dataType: 'FLOAT', value: { floatValue: 8 } } }
        ]
      }
    },
    {
      guid: guid(5),
      type: 'VARIABLE_SET',
      name: 'Brand',
      phase: 'CREATED',
      parentIndex: { guid: page, position: '#' },
      variableSetModes: [{ id: guid(11), name: 'Light' }]
    },
    {
      guid: guid(6),
      type: 'VARIABLE_OVERRIDE',
      phase: 'CREATED',
      parentIndex: { guid: page, position: '$' },
      variableSetID: { guid: guid(5) },
      overriddenVariableId: { assetRef: { key: 'size', version: '1' } },
      variableDataValues: {
        entries: [
          { modeID: guid(11), variableData: { dataType: 'FLOAT', value: { floatValue: 24 } } }
        ]
      }
    }
  ]
}

export async function extendedCollectionFile(): Promise<Uint8Array<ArrayBuffer>> {
  await initCodec()
  return writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: getCompiledSchema().encodeMessage({
      type: 'NODE_CHANGES',
      nodeChanges: extendedCollectionRecords()
    }),
    thumbnailPNG: new Uint8Array(),
    metaJSON: '{}'
  }).slice()
}
