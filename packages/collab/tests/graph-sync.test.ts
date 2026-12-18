import { describe, expect, test } from 'bun:test'

import { createYjsGraphSync, registerYjsObservers, type CollabEditor } from '#collab/index'
import * as Y from 'yjs'

import { SceneGraph } from '@open-pencil/scene-graph'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  createSlide,
  createSlideGrid,
  createSlideRow,
  defaultLayerAnimation,
  type SlideSettings
} from '@open-pencil/scene-graph/slides'
import { easingPreset } from '@open-pencil/scene-graph/variables'

/** An editor with nothing to redraw and no edits of its own, as a server reading a room has. */
function headlessEditor(graph: SceneGraph): CollabEditor {
  return {
    graph,
    isReadOnly: () => true,
    onEditorEvent: () => () => undefined,
    requestRender: () => undefined,
    refreshVariables: () => undefined,
    refreshDocumentSettings: () => undefined
  }
}

function graphSync(ydoc: Y.Doc, editor: CollabEditor) {
  return createYjsGraphSync({
    getEditor: () => editor,
    getYdoc: () => ydoc,
    getYnodes: () => ydoc.getMap('nodes'),
    getYimages: () => ydoc.getMap('images'),
    setSuppressYjsEvents: () => undefined
  })
}

/** What a guest's graph holds once it reads a room as a relay stores it. */
function readRoom(room: Y.Doc): SceneGraph {
  const ydoc = new Y.Doc()
  const graph = new SceneGraph()
  const editor = headlessEditor(graph)
  const sync = graphSync(ydoc, editor)
  registerYjsObservers({
    editor,
    ynodes: ydoc.getMap<Y.Map<unknown>>('nodes'),
    yimages: ydoc.getMap('images'),
    getSuppressYjsEvents: () => false,
    setSuppressGraphSync: () => undefined,
    applyYjsToGraph: sync.applyYjsToGraph
  })
  Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(room))
  return graph
}

describe('room document to graph', () => {
  test('carries slides with their notes and transitions, and their layers with animations', () => {
    const source = new SceneGraph()
    const row = createSlideRow(source, createSlideGrid(source, source.getPages()[0].id).id)
    const slide = createSlide(source, row.id)
    const settings = {
      skipped: true,
      notes: 'Say hello',
      transition: {
        style: 'DISSOLVE',
        duration: 0.5,
        easing: easingPreset('SPRING_PRESET_ONE'),
        timing: { type: 'AFTER_DELAY', delay: 2 }
      }
    } satisfies SlideSettings
    source.updateNode(slide.id, { slide: settings })
    const title = source.createNode('TEXT', slide.id, { animation: defaultLayerAnimation(0) })
    const room = new Y.Doc()
    graphSync(room, headlessEditor(source)).syncAllNodesToYjs()

    const graph = readRoom(room)
    expect(graph.getNode(slide.id)).toMatchObject({
      type: 'SLIDE',
      parentId: row.id,
      slide: settings
    })
    expect(graph.getNode(title.id)?.animation).toEqual(defaultLayerAnimation(0))
  })

  test('drops a size an older build recorded for a layer inside an instance, and keeps a nested instance’s', () => {
    const source = new SceneGraph()
    const page = source.getPages()[0].id
    const icon = source.createNode('COMPONENT', page, { width: 16, height: 16 })
    const card = source.createNode('COMPONENT', page, { width: 120, height: 100 })
    source.createNode('RECTANGLE', card.id, { width: 40, height: 20 })
    source.createInstance(icon.id, card.id)
    const instance = source.createInstance(card.id, page)
    if (!instance) throw new Error('Expected an instance')
    const [bar, glyph] = source.getChildren(instance.id)
    for (const layer of [bar, glyph])
      for (const field of ['width', 'height', 'opacity'])
        setInstanceOverride(instance.instanceOverrides, instance.id, layer.id, field)
    const room = new Y.Doc()
    graphSync(room, headlessEditor(source)).syncAllNodesToYjs()

    const kept = readRoom(room).getNode(instance.id)?.instanceOverrides.descendants
    expect([...(kept?.get(bar.id)?.keys() ?? [])]).toEqual(['opacity'])
    expect([...(kept?.get(glyph.id)?.keys() ?? [])]).toEqual(['width', 'height', 'opacity'])
  })

  test('reads a room saved as a Yjs update into a graph without an editor', () => {
    const source = new SceneGraph()
    const page = source.addPage('Cover')
    const frame = source.createNode('FRAME', page.id, { name: 'Hero', width: 320, height: 200 })
    source.createNode('RECTANGLE', frame.id, { name: 'Badge', x: 12, y: 8 })
    const room = new Y.Doc()
    graphSync(room, headlessEditor(source)).syncAllNodesToYjs()

    // What a relay stores, read back by something that never saw the editor.
    const graph = readRoom(room)

    const cover = graph.getPages().find((candidate) => candidate.name === 'Cover')
    expect(cover?.id).toBe(page.id)
    const hero = graph.getNode(frame.id)
    expect(hero).toMatchObject({ name: 'Hero', width: 320, height: 200, parentId: page.id })
    expect(graph.getChildren(frame.id).map((child) => child.name)).toEqual(['Badge'])
  })
})
