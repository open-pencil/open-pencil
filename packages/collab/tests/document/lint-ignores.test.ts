import { describe, expect, test } from 'bun:test'

import { bindDocumentSync, roomDocumentData } from '#collab/document/sync'
import type { CollabEditor } from '#collab/editor'
import { claimRoot } from '#collab/shared-tree/fields'
import * as Y from 'yjs'

import { SceneGraph, type LintIgnore } from '@open-pencil/scene-graph'
import {
  isPluginDataEntry,
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

function sequentialIds() {
  let next = 0
  return () => `0:${++next}`
}

function peer() {
  const graph = new SceneGraph(sequentialIds())
  const editor: CollabEditor = {
    graph,
    isReadOnly: () => false,
    onEditorEvent: (event, handler) =>
      event === 'node:updated'
        ? graph.onNodeEvents({ updated: handler as (id: string, changes: object) => void })
        : () => undefined,
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined
  }
  const ydoc = new Y.Doc()
  const meta = ydoc.getMap<unknown>('meta')
  claimRoot(meta, graph.rootId)
  const sync = bindDocumentSync({ editor, ydoc, data: roomDocumentData(ydoc), meta })
  sync.follow()
  return { graph, ydoc }
}

function storedIgnores(graph: SceneGraph) {
  const root = graph.getNode(graph.rootId)
  return root?.pluginData.find((entry) =>
    isPluginDataEntry(entry, OPEN_PENCIL_PLUGIN_DATA.lintIgnores)
  )?.value
}

function ignore(graph: SceneGraph, entry: LintIgnore) {
  const root = graph.getNode(graph.rootId)
  if (!root) {
    throw new Error('A document has a root')
  }
  const current = readPluginData(root.pluginData, OPEN_PENCIL_PLUGIN_DATA.lintIgnores) ?? []
  graph.updateNode(root.id, {
    pluginData: withPluginData(root.pluginData, OPEN_PENCIL_PLUGIN_DATA.lintIgnores, [
      ...current,
      entry
    ])
  })
}

function ignoresOf(graph: SceneGraph) {
  const root = graph.getNode(graph.rootId)
  return readPluginData(root?.pluginData ?? [], OPEN_PENCIL_PLUGIN_DATA.lintIgnores) ?? []
}

describe('design check ignores in a room', () => {
  test('two people ignoring at once both keep their ignore', () => {
    const first = peer()
    const second = peer()
    const contrast = { nodeId: '0:2', ruleId: 'color-contrast' }
    const textSize = { nodeId: '0:2', ruleId: 'min-text-size' }

    ignore(first.graph, contrast)
    ignore(second.graph, textSize)
    Y.applyUpdate(second.ydoc, Y.encodeStateAsUpdate(first.ydoc))
    Y.applyUpdate(first.ydoc, Y.encodeStateAsUpdate(second.ydoc))

    expect(ignoresOf(first.graph)).toEqual([contrast, textSize])
    expect(ignoresOf(second.graph)).toEqual([contrast, textSize])
  })

  test('a peer ignore arrives outside any edit in progress', () => {
    const first = peer()
    const second = peer()
    const arrivedOutsideEdits: boolean[] = []
    second.graph.onNodeEvents({
      updated: (id) => {
        if (id === second.graph.rootId) {
          arrivedOutsideEdits.push(second.graph.isWritingOutsideEdits)
        }
      }
    })

    ignore(first.graph, { nodeId: '0:2', ruleId: 'color-contrast' })
    Y.applyUpdate(second.ydoc, Y.encodeStateAsUpdate(first.ydoc))

    expect(arrivedOutsideEdits).toEqual([true])
  })

  test('a room ignore a file could not hold stays out of the document', () => {
    const first = peer()
    const second = peer()
    const valid = { nodeId: '0:2', ruleId: 'color-contrast' }

    ignore(first.graph, valid)
    const ignores = roomDocumentData(first.ydoc).ignores
    first.ydoc.transact(() => {
      ignores.set(
        'unnamed-layer',
        new Y.Map<unknown>([
          ['nodeId', ''],
          ['ruleId', 'min-text-size']
        ])
      )
    })
    Y.applyUpdate(second.ydoc, Y.encodeStateAsUpdate(first.ydoc))

    expect(storedIgnores(second.graph)).toBe(JSON.stringify([valid]))
  })
})
