import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import {
  adjustedIconGeometry,
  adjustedIconLabel,
  componentsNamed,
  disposeEditors,
  editorOf,
  iconData,
  INSIDE_ICON,
  layer,
  LIBRARY_ICON,
  opened,
  record,
  records,
  written
} from '#core-tests/helpers/fig/missing-component'
import { rebuildGraph } from '#core-tests/helpers/history/storable'

import type { Editor } from '@open-pencil/core'
import { parseFigmaClipboard } from '@open-pencil/fig/clipboard'
import { symbolDataOf } from '@open-pencil/fig/instance-overrides'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'

beforeAll(initCodec)
afterEach(disposeEditors)

describe('a full save of instances whose component the file lacks', () => {
  test('writes the component, scale, and values each was read with', async () => {
    const saved = await written((await opened()).graph)
    expect(record(saved, 'Icon').symbolData).toEqual(iconData)
    expect(symbolDataOf(record(saved, 'Page icon'))).toEqual({
      symbolID: LIBRARY_ICON,
      uniformScaleFactor: 2
    })
    const adjusted = record(saved, 'Adjusted icon')
    expect(symbolDataOf(adjusted)).toEqual({
      symbolID: LIBRARY_ICON,
      uniformScaleFactor: 2,
      symbolOverrides: [{ guidPath: { guids: [INSIDE_ICON] }, visible: false }]
    })
    expect(adjusted.opacity).toBe(0.5)
    expect(adjusted.componentPropAssignments).toEqual(adjustedIconLabel)
    expect(adjusted.derivedSymbolData).toEqual(adjustedIconGeometry)
  })

  test('opens and saves again the same', async () => {
    const saved = await written((await opened()).graph)
    const again = await written((await opened(saved)).graph)
    expect(record(again, 'Icon').symbolData).toEqual(iconData)
    expect(record(again, 'Adjusted icon').symbolData).toEqual(
      record(saved, 'Adjusted icon').symbolData
    )
  })

  test('writes edits made to the layer over what the file said of it', async () => {
    const { graph } = await opened()
    graph.updateNode(layer(graph, 'Adjusted icon').id, { opacity: 0.25 })
    const reopened = await opened(await written(graph))
    expect(layer(reopened.graph, 'Adjusted icon').opacity).toBe(0.25)
  })

  test('names the component a library later brings, and the missing one after undo', async () => {
    const editor = await opened()
    const { graph } = editor
    const icon = layer(graph, 'Adjusted icon')
    const star = layer(graph, 'Star')
    editor.recordEdit({ label: 'Swap' }, () =>
      graph.swapInstanceComponent(icon.id, star.id, { keepName: true })
    )
    const swapped = record(await written(graph), 'Adjusted icon')
    expect(symbolDataOf(swapped)?.symbolID).toEqual(guid(31))
    expect(swapped.componentPropAssignments).toBeUndefined()
    editor.undoAction()
    expect(record(await written(graph), 'Adjusted icon').symbolData?.symbolID).toEqual(LIBRARY_ICON)
  })

  test('writes the scale a resized layer has now', async () => {
    const { graph } = await opened()
    graph.updateNode(layer(graph, 'Page icon').id, { componentScale: 3 })
    expect(symbolDataOf(record(await written(graph), 'Page icon'))?.uniformScaleFactor).toBe(3)
  })

  test('writes a detached instance as a frame', async () => {
    const { graph } = await opened()
    graph.detachInstance(layer(graph, 'Page icon').id)
    const detached = record(await written(graph), 'Page icon')
    expect(detached.type).toBe('FRAME')
    expect(detached.symbolData).toBeUndefined()
  })

  const takers: Array<[string, (graph: SceneGraph) => void]> = [
    [
      'another layer',
      (graph) => {
        graph.createNodeWithId('99:1', 'RECTANGLE', graph.getPages()[0].id, { name: 'Unrelated' })
      }
    ],
    [
      'a variable collection',
      (graph) => {
        const { id, ...collection } = graph.createCollection('Unrelated')
        graph.variableCollections.delete(id)
        graph.addCollection({ ...collection, id: '99:1' })
      }
    ],
    [
      'a variable',
      (graph) => {
        const collection = graph.createCollection('Unrelated')
        const { id, ...variable } = graph.createVariable('Unrelated', 'BOOLEAN', collection.id)
        graph.removeVariable(id)
        graph.addVariable({ ...variable, id: '99:1' })
      }
    ]
  ]
  for (const [taker, take] of takers) {
    test(`names no component where ${taker} has the GUID`, async () => {
      const { graph } = await opened()
      take(graph)
      expect(componentsNamed(await written(graph), 'Icon')).toEqual([undefined])
    })
  }
})

describe('copies of an instance whose component the file lacks', () => {
  const inPlacedBadge = (graph: SceneGraph) =>
    layer(graph, 'Adjusted icon', layer(graph, 'Placed badge').id)

  const adopting: Array<[string, (editor: Editor) => void]> = [
    [
      'detaching the instance around it',
      ({ graph }) => {
        graph.detachInstance(layer(graph, 'Placed badge').id)
      }
    ],
    [
      'duplicating it out of its instance',
      ({ graph }) => {
        graph.cloneTree(inPlacedBadge(graph).id, graph.getPages()[0].id)
      }
    ],
    [
      'duplicating the layer itself',
      ({ graph }) => {
        const badge = layer(graph, 'Badge')
        graph.cloneTree(layer(graph, 'Adjusted icon', badge.id).id, graph.getPages()[0].id)
      }
    ]
  ]
  for (const [edit, apply] of adopting) {
    test(`keep naming it after ${edit}`, async () => {
      const editor = await opened()
      apply(editor)
      const changes = await written(editor.graph)
      expect(componentsNamed(changes, 'Adjusted icon')).toEqual([LIBRARY_ICON, LIBRARY_ICON])
      const scales = changes
        .filter(({ name }) => name === 'Adjusted icon')
        .map((change) => symbolDataOf(change)?.uniformScaleFactor)
      expect(scales).toEqual([2, 2])
    })
  }

  const assignmentsWritten = async (graph: SceneGraph) =>
    (await written(graph))
      .filter(({ name }) => name === 'Adjusted icon')
      .map((change) => change.componentPropAssignments)

  test('leave the saved values behind where the instance around it gave its own', async () => {
    const own = [{ defID: guid(8, 99), value: { textValue: { characters: 'Own' } } }]
    const givingValues = records.map((change) =>
      change.name === 'Placed badge'
        ? {
            ...change,
            symbolData: {
              symbolID: guid(10),
              symbolOverrides: [{ guidPath: { guids: [guid(12)] }, componentPropAssignments: own }]
            }
          }
        : change
    ) as NodeChange[]
    const { graph } = await opened(givingValues)
    graph.detachInstance(layer(graph, 'Placed badge').id)
    expect(await assignmentsWritten(graph)).toEqual([adjustedIconLabel, undefined])
  })

  test('keep no saved value the component dropped after the instance was duplicated', async () => {
    const { graph } = await opened()
    const duplicate = graph.cloneTree(layer(graph, 'Placed badge').id, graph.getPages()[0].id)
    if (!duplicate) {
      throw new Error('No duplicate')
    }
    const badge = layer(graph, 'Badge')
    graph.updateNode(layer(graph, 'Adjusted icon', badge.id).id, {
      componentPropertyAssignments: {}
    })
    graph.syncInstances(badge.id)
    graph.detachInstance(duplicate.id)
    expect(await assignmentsWritten(graph)).toEqual([undefined, undefined])
  })

  test('keep no saved value the component dropped before the instance was made', async () => {
    const { graph } = await opened()
    const badge = layer(graph, 'Badge')
    graph.updateNode(layer(graph, 'Adjusted icon', badge.id).id, {
      componentPropertyAssignments: {}
    })
    const made = graph.createInstance(badge.id, graph.getPages()[0].id)
    if (!made) {
      throw new Error('No instance')
    }
    graph.detachInstance(made.id)
    expect(await assignmentsWritten(graph)).toEqual([undefined, undefined])
  })

  test('keep naming it when pasted in the same document', async () => {
    const editor = await opened()
    editor.select([inPlacedBadge(editor.graph).id])
    const { snapshot } = await editor.prepareCopy()
    if (!snapshot) {
      throw new Error('No snapshot')
    }
    editor.select([])
    await editor.pasteSnapshot(snapshot)
    expect(componentsNamed(await written(editor.graph), 'Adjusted icon')).toEqual([
      LIBRARY_ICON,
      LIBRARY_ICON
    ])
  })

  test('leave no bytes of the missing component on the Figma clipboard', async () => {
    const outline = new Uint8Array([222, 173, 190, 239])
    const outlined = records.map((change) =>
      change.name === 'Page icon'
        ? {
            ...change,
            derivedSymbolData: [
              {
                guidPath: { guids: [INSIDE_ICON] },
                fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: 0 }]
              }
            ]
          }
        : change
    )
    const editor = await opened(outlined, [outline])
    editor.select([layer(editor.graph, 'Page icon').id])
    const copied = await parseFigmaClipboard((await editor.prepareCopy()).html)
    expect(copied?.nodes.map(({ name }) => name)).toContain('Page icon')
    expect(copied?.blobs).toEqual([])
  })

  for (const name of ['Badge', 'Page icon']) {
    test(`paste into another document from ${name}, naming no component there`, async () => {
      const editor = await opened()
      editor.select([layer(editor.graph, name).id])
      const { html } = await editor.prepareCopy()
      const target = editorOf(new SceneGraph())
      await target.pasteFromHTML(html)
      const icons = target.graph
        .flattenTree(target.graph.rootId)
        .filter(({ node }) => node.type === 'INSTANCE')
      expect(icons.map(({ node }) => node.name)).toEqual(
        name === 'Badge' ? ['Icon', 'Adjusted icon'] : ['Page icon']
      )
      expect(icons.map(({ node }) => node.componentId)).toEqual(icons.map(() => null))
    })
  }
})

for (const order of ['after', 'before']) {
  test(`a layer written ${order} it takes no missing component's GUID from its own file`, async () => {
    const { graph } = await opened()
    const page = graph.getPages()[0]
    const clash = graph.createNode('RECTANGLE', page.id, { name: 'Clash' })
    graph.updateNode(clash.id, { source: { ...clash.source, id: guidToString(LIBRARY_ICON) } })
    if (order === 'before') {
      graph.insertChildAt(clash.id, page.id, 0)
    }
    // A document no file was opened into, as in a room, has no saved records to keep GUIDs for.
    const changes = await written(rebuildGraph(graph))
    expect(record(changes, 'Clash').guid).not.toEqual(LIBRARY_ICON)
    expect(componentsNamed(changes, 'Page icon')).toEqual([LIBRARY_ICON])
  })
}

for (const resource of ['variable', 'collection', 'component property'] as const) {
  test(`a ${resource} a layer from another file renumbers leaves the missing component its GUID`, async () => {
    const { graph } = await opened()
    const id = guidToString(LIBRARY_ICON)
    const { id: collectionId, ...collection } = graph.createCollection('Colors')
    if (resource === 'variable') {
      graph.addVariable({ ...graph.createVariable('Red', 'BOOLEAN', collectionId), id })
    } else if (resource === 'collection') {
      graph.addCollection({ ...collection, id })
    } else {
      graph.updateNode(layer(graph, 'Star').id, {
        componentPropertyDefinitions: [{ id, name: 'Shiny', type: 'BOOLEAN', defaultValue: 'true' }]
      })
    }
    const clash = graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Clash' })
    graph.updateNode(clash.id, { source: { ...clash.source, id } })
    const changes = await written(rebuildGraph(graph))
    expect(componentsNamed(changes, 'Page icon')).toEqual([LIBRARY_ICON])
    expect(changes.map((change) => change.guid)).not.toContainEqual(LIBRARY_ICON)
  })
}
