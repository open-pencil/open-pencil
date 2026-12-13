import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

const saved = [{ x: 0, y: 8, fontSize: 12, firstCharacter: 0, commandsBlob: Uint8Array.of(0) }]

function placed(mode: 'HORIZONTAL' | 'VERTICAL', layer: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const master = graph.createNode('COMPONENT', page, { layoutMode: mode, width: 100, height: 40 })
  const source = graph.createNode('TEXT', master.id, {
    text: 'A',
    width: 100,
    height: 40,
    textAutoResize: 'NONE',
    ...layer
  })
  const instance = expectDefined(graph.createInstance(master.id, page))
  graph.updateNode(instance.id, { width: 160, height: 75 })
  recordInstanceOverride(graph, instance.id, ['width', 'height'])
  const [copy] = graph.getChildren(instance.id)
  const sync = () => graph.syncInstances(master.id)
  return { graph, copy, source, sync }
}

for (const ownText of [false, true]) {
  test(`text filling its placed row keeps the measured line width with ${ownText ? 'local' : 'inherited'} characters`, () => {
    const { graph, copy, sync, source } = placed('HORIZONTAL', {
      layoutGrow: 1,
      textAutoResize: 'HEIGHT'
    })
    if (ownText) {
      graph.updateNode(copy.id, { text: 'B' })
      recordInstanceOverride(graph, copy.id, ['text'])
    }
    graph.updateNode(copy.id, {
      width: 160,
      derivedLayout: { x: 0, y: 0, width: 160, height: 40 },
      derivedTextGlyphs: saved
    })
    sync()
    expect(copy.width).toBe(160)
    expect(copy.derivedLayout?.width).toBe(160)
    expect(copy.derivedTextGlyphs).toEqual(saved)
    graph.updateNode(source.id, { fontSize: 24 })
    sync()
    expect(copy.width).toBe(160)
    expect(copy.fontSize).toBe(24)
    expect(copy.derivedLayout).toBeNull()
    expect(copy.derivedTextGlyphs?.length ?? 0).toBe(0)
    graph.updateNode(source.id, { layoutGrow: 0, width: 80 })
    sync()
    expect(copy.width).toBe(80)
  })
}

test('text filling a column keeps its height but follows the fixed width', () => {
  const { graph, copy, sync, source } = placed('VERTICAL', { layoutGrow: 1 })
  graph.updateNode(copy.id, { height: 75 })
  graph.updateNode(source.id, { width: 90 })
  sync()
  expect([copy.width, copy.height]).toEqual([90, 75])
})

test('stretched text keeps the cross-axis space its column gave it', () => {
  const { graph, copy, sync, source } = placed('VERTICAL', { layoutAlignSelf: 'STRETCH' })
  graph.updateNode(copy.id, { width: 160 })
  graph.updateNode(source.id, { height: 30 })
  sync()
  expect([copy.width, copy.height]).toEqual([160, 30])
})

test('an absolute child with a stored grow factor does not fill the row', () => {
  const { graph, copy, sync, source } = placed('HORIZONTAL', {
    layoutPositioning: 'ABSOLUTE',
    layoutGrow: 1
  })
  graph.updateNode(source.id, { width: 80 })
  sync()
  expect(copy.width).toBe(80)
})
