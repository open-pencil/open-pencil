import { beforeAll, expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createComponentPropertyId } from '@open-pencil/scene-graph/components'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
})

for (const replacement of ['B', '']) {
  test(`a property change to ${JSON.stringify(replacement)} keeps the inherited face without copying the component's outlines`, async () => {
    let graph = new SceneGraph()
    const page = graph.getPages()[0].id,
      property = createComponentPropertyId()
    const master = graph.createNode('COMPONENT', page, {
      componentPropertyDefinitions: [
        { id: property, type: 'TEXT', name: 'Title', defaultValue: 'A' }
      ]
    })
    const face = { fontFamily: 'Example', fontStyle: 'Book', fontWeight: 350, italic: true }
    const source = graph.createNode('TEXT', master.id, {
      text: 'A',
      ...face,
      componentPropertyReferences: [{ field: 'TEXT', propertyId: property }],
      derivedTextGlyphs: [
        { firstCharacter: 0, x: 0, y: 8, fontSize: 12, commandsBlob: Uint8Array.of(0) }
      ]
    })
    const copy = expectDefined(graph.createInstance(master.id, page)),
      sibling = expectDefined(graph.createInstance(master.id, page))
    const inst = new FigmaAPI(graph).wrapNode(copy.id) as FigmaInstanceNode
    inst.setProperties({ [Object.keys(inst.componentProperties)[0]]: replacement })
    const local = (family: string, style: string) => {
      const placement = expectDefined(graph.createInstance(master.id, page))
      const api = new FigmaAPI(graph).wrapNode(placement.id) as FigmaInstanceNode
      api.setProperties({ [Object.keys(api.componentProperties)[0]]: replacement })
      const [label] = graph.getChildren(placement.id)
      graph.updateNode(label.id, {
        fontFamily: family,
        fontStyle: style,
        fontWeight: 400,
        italic: false
      })
      recordInstanceOverride(graph, label.id, ['fontFamily', 'fontStyle', 'fontWeight', 'italic'])
      return placement.id
    }
    const otherFamily = local('Other', 'Book'),
      otherStyle = local('Example', 'Regular'),
      explicitBook = local('Example', 'Book')
    for (let pass = 0; pass < 2; pass++) {
      const bytes = await exportFigFile(graph)
      const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
      const record = expectDefined(
        nodeChanges.find((x) => x.guid && guidToString(x.guid) === source.id)
      )
      expect(record.derivedTextData?.fontMetaData?.[0]?.fontWeight).toBe(350)
      if (pass === 0) {
        const placed = expectDefined(
          nodeChanges.find((x) => x.guid && guidToString(x.guid) === copy.id)
        )
        placed.derivedSymbolData = [
          {
            guidPath: { guids: [expectDefined(record.guid)] },
            derivedTextData: { layoutSize: { x: 30, y: 12 } }
          }
        ]
        const layoutOnly = await parseFigFile(archiveOfRecords(nodeChanges))
        expect(layoutOnly.getChildren(copy.id)[0]).toMatchObject({ ...face, text: replacement })
      }
      graph = await parseFigFile(bytes.slice().buffer)
      const [label] = graph.getChildren(copy.id)
      expect(graph.getNode(source.id)).toMatchObject(face)
      expect(graph.getChildren(sibling.id)[0]).toMatchObject(face)
      expect(label.text).toBe(replacement)
      expect(label.derivedTextGlyphs?.length ?? 0).toBe(0)
      expect(label).toMatchObject(face)
      for (const id of [otherFamily, otherStyle, explicitBook]) {
        const [own] = graph.getChildren(id)
        expect([own.fontWeight, own.italic]).toEqual([400, false])
        expect(own.text).toBe(replacement)
      }
      graph.syncInstances(master.id)
      expect(label).toMatchObject(face)
      expect(label.derivedTextGlyphs?.length ?? 0).toBe(0)
    }
  })
}
