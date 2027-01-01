import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
})

const wide = { x: 120, y: 60 }
const tall = { x: 60, y: 90 }

for (const lock of [true, false]) {
  test(`a placed instance keeps its local aspect ${lock ? 'lock' : 'unlock'} until reset`, async () => {
    let graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const original = lock ? null : wide
    const local = lock ? wide : null
    const master = graph.createNode('COMPONENT', page, {
      width: wide.x,
      height: wide.y,
      targetAspectRatio: original
    })
    graph.createNode('RECTANGLE', master.id)
    const copy = expectDefined(graph.createInstance(master.id, page))
    const sibling = expectDefined(graph.createInstance(master.id, page))
    const instance = () => new FigmaAPI(graph).wrapNode(copy.id) as FigmaInstanceNode
    const claimed = (id: string) =>
      hasInstanceOverride(
        expectDefined(graph.getNode(id)).instanceOverrides,
        id,
        id,
        'targetAspectRatio'
      )
    if (lock) instance().lockAspectRatio()
    else instance().unlockAspectRatio()
    instance().children[0].lockAspectRatio()
    expect(instance().children[0].targetAspectRatio).toBeNull()
    expect(instance().targetAspectRatio).toEqual(local)
    expect(claimed(copy.id)).toBe(true)
    for (let pass = 0; pass < 3; pass++) {
      if (pass === 1) {
        graph.updateNode(master.id, { targetAspectRatio: tall })
        graph.syncInstances(master.id)
        expect(instance().targetAspectRatio).toEqual(local)
        expect(graph.getNode(sibling.id)?.targetAspectRatio).toEqual(tall)
      }
      if (pass === 2) instance().resetOverrides()
      const bytes = await exportFigFile(graph)
      const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
      const claims = (id: string) => {
        const node = expectDefined(nodeChanges.find((n) => n.guid && guidToString(n.guid) === id))
        return symbolOverridesOf(node).filter((row) => row.targetAspectRatio !== undefined)
      }
      expect(claims(sibling.id)).toHaveLength(0)
      const own = claims(copy.id)
      expect(own).toHaveLength(pass === 2 ? 0 : 1)
      if (pass !== 2) {
        expect(own[0].guidPath?.guids?.map(guidToString)).toEqual([master.id])
        expect(own[0].targetAspectRatio).toEqual(lock ? { value: wide } : {})
      }
      graph = await parseFigFile(bytes.slice().buffer)
      expect(claimed(copy.id)).toBe(pass !== 2)
      expect(claimed(sibling.id)).toBe(false)
      expect(instance().targetAspectRatio).toEqual(pass === 2 ? tall : local)
      expect(graph.getNode(sibling.id)?.targetAspectRatio).toEqual(pass ? tall : original)
    }
  })
}
