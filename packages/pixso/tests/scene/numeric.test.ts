import { expect, test } from 'bun:test'

import { sharedFace } from '#pixso/scene/numeric.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import { SceneGraph } from '@open-pencil/scene-graph'

function sharedFaceFixture() {
  const graph = new SceneGraph()
  const page = graph.addPage('Page')
  const guid = { sessionID: 1, localID: 2 }
  const fontName = { family: 'Golos Text', style: 'Regular', postscript: 'GolosText-Regular' }
  const lineHeight = { value: 20, units: 'PIXELS' }
  const letterSpacing = { value: 0, units: 'PERCENT' }
  const fontMetaData = [{ key: fontName, fontWeight: 400 }]
  const style: PixsoLayer = {
    id: '1:2',
    parent: undefined,
    position: '',
    kind: 'TEXT',
    raw: { guid, fontName, textData: { fontMetaData }, letterSpacing, lineHeight }
  }
  const source: PixsoLayer = {
    id: '1:3',
    parent: undefined,
    position: '',
    kind: 'TEXT',
    raw: { fontName, inheritTextStyleID: { sessionID: 1, localID: 4 } }
  }
  const face = { fontSize: 16, fontFamily: 'Golos', fontStyle: 'Text Regular', fontWeight: 400 }
  const target = graph.createNode('TEXT', page.id, {
    ...face,
    sharedStyleType: 'TEXT'
  })
  graph.updateNode(target.id, { source: { ...target.source, id: style.id } })
  const copy = graph.createNode('TEXT', page.id, { ...face, textStyleId: style.id })
  const ctx = {
    graph,
    layers: new Map([[style.id, style]]),
    nodeIds: new Map([[style.id, target.id]])
  }
  const override = { inheritTextStyleID: guid, fontSize: 16, lineHeight, letterSpacing }
  return { ctx, source, copy, target, override, fontMetaData }
}

test('admits a redirected face only with matching style identity and cached metadata', () => {
  const { ctx, source, copy, target, override, fontMetaData } = sharedFaceFixture()
  expect(sharedFace(ctx, override, source, copy, { fontMetaData })?.id).toBe(target.id)
  expect(sharedFace(ctx, override, source, copy, { fontMetaData: [] })).toBeUndefined()
  source.raw.inheritTextStyleID = override.inheritTextStyleID
  expect(sharedFace(ctx, override, source, copy, { fontMetaData })).toBeUndefined()
})
