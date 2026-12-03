import { expect, test } from 'bun:test'

import { bindVariableSync, type CollabEditor } from '#collab/index'
import * as Y from 'yjs'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

function sharedTheme() {
  const graph = new SceneGraph()
  const theme = graph.createCollection('Theme')
  const brand = graph.createVariable('Brand', 'FLOAT', theme.id, 1)
  const accent = graph.createVariable('Accent', 'FLOAT', theme.id, 2)
  const editor: CollabEditor = {
    graph,
    isReadOnly: () => false,
    onEditorEvent: () => () => undefined,
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined
  }
  const ydoc = new Y.Doc()
  const yvariables = ydoc.getMap<Y.Map<unknown>>('variables')
  const ycollections = ydoc.getMap<Y.Map<unknown>>('collections')
  const sync = bindVariableSync({ editor, ydoc, yvariables, ycollections })
  sync.share()
  return { graph, theme, brand, accent, ydoc, sync }
}

function peerOf(room: Y.Doc) {
  const peer = new Y.Doc()
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(room))
  return {
    yvariables: peer.getMap<Y.Map<unknown>>('variables'),
    ycollections: peer.getMap<Y.Map<unknown>>('collections'),
    sendTo: (target: Y.Doc) =>
      Y.applyUpdate(target, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(target)))
  }
}

test('a malformed room record marked deleted leaves its variable in the collection', () => {
  const { graph, theme, brand, accent, ydoc } = sharedTheme()
  const peer = peerOf(ydoc)

  const record = expectDefined(peer.yvariables.get(accent.id), 'accent record')
  record.set('name', 42)
  record.set('deleted', true)
  expectDefined(peer.ycollections.get(theme.id), 'theme record').set('name', 'Palette')
  peer.sendTo(ydoc)

  expect(graph.variableCollections.get(theme.id)?.variableIds).toEqual([brand.id, accent.id])
})

test('a malformed room record keeps a variable this peer deleted out of the collection', () => {
  const { graph, theme, brand, accent, ydoc, sync } = sharedTheme()
  graph.deleteVariable(accent.id)
  sync.share()
  const peer = peerOf(ydoc)

  expectDefined(peer.yvariables.get(accent.id), 'accent record').set('name', 42)
  expectDefined(peer.ycollections.get(theme.id), 'theme record').set('variableIds', [
    brand.id,
    accent.id
  ])
  peer.sendTo(ydoc)

  expect(graph.variableCollections.get(theme.id)?.variableIds).toEqual([brand.id])
})
