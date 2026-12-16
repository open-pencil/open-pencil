import { describe, expect, test } from 'bun:test'

import type { EnabledLibraryBinding } from '@open-pencil/scene-graph'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

const { enabledLibraries } = OPEN_PENCIL_PLUGIN_DATA

const ASSET = {
  key: 'button',
  type: 'COMPONENT',
  name: 'Button',
  description: '',
  contentHash: 'abc'
} as const

function stored(bindings: unknown): EnabledLibraryBinding[] | undefined {
  return readPluginData(
    [{ pluginId: 'open-pencil', key: 'enabledLibraries', value: JSON.stringify(bindings) }],
    enabledLibraries
  )
}

describe('the libraries a document enables', () => {
  test('keep where each library is and the assets of the version in use', () => {
    const bindings: EnabledLibraryBinding[] = [
      {
        libraryId: 'files',
        revisionId: 'r1',
        enabled: true,
        name: 'Design system',
        location: { kind: 'file', path: '../design-system/library.fig' },
        assets: [ASSET]
      },
      {
        libraryId: 'bucket',
        revisionId: 'r2',
        enabled: true,
        location: {
          kind: 'bucket',
          endpoint: 'https://s3.example.com',
          bucket: 'team',
          documentId: 'doc-1'
        }
      },
      {
        libraryId: 'cloud',
        revisionId: 'r3',
        enabled: false,
        location: { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId: 'ws' }
      },
      { libraryId: 'gallery', revisionId: 'r4', enabled: true, location: { kind: 'community' } }
    ]
    const entries = withPluginData([], enabledLibraries, bindings)
    expect(readPluginData(entries, enabledLibraries)).toEqual(bindings)
  })

  test('keep a library whose location or assets fail to read, without them', () => {
    expect(
      stored([
        {
          libraryId: 'files',
          revisionId: 'r1',
          enabled: true,
          location: { kind: 'file', path: '' },
          assets: [{ key: 'button' }]
        },
        { libraryId: 'other', revisionId: 'r2', enabled: true, location: { kind: 'ftp' } }
      ])
    ).toEqual([
      { libraryId: 'files', revisionId: 'r1', enabled: true },
      { libraryId: 'other', revisionId: 'r2', enabled: true }
    ])
  })

  test('read an asset saved without a description as one with none', () => {
    const { description: _description, ...saved } = ASSET
    expect(
      stored([{ libraryId: 'files', revisionId: 'r1', enabled: true, assets: [saved] }])
    ).toEqual([{ libraryId: 'files', revisionId: 'r1', enabled: true, assets: [ASSET] }])
  })
})
