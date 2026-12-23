import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import type { GUID } from '@open-pencil/kiwi/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor } from '#core/editor'
import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'
import { populateFigPage } from '#core/kiwi/fig/session/document-state'

type Editor = ReturnType<typeof createEditor>

interface SlotAssignment {
  varValue?: { value?: { slotContentIdValue?: { guid?: GUID }; textValue?: string } }
}

type SlotRecord = NodeChange & {
  isSlotContent?: boolean
  componentPropAssignments?: SlotAssignment[]
  symbolData?: {
    symbolOverrides?: Array<{
      guidPath?: { guids: GUID[] }
      componentPropAssignments?: SlotAssignment[]
    }>
  }
}

beforeAll(async () => {
  await initCodec()
})

const editors: Editor[] = []

function openEditor(...args: Parameters<typeof createEditor>): Editor {
  const editor = createEditor(...args)
  editors.push(editor)
  return editor
}

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

const firstPage = (graph: SceneGraph) => expectDefined(graph.getPages().at(0)).id

function find(graph: SceneGraph, root: string, name: string): SceneNode {
  const match = graph.flattenTree(root).find(({ node }) => node.name === name)
  return expectDefined(match?.node, name)
}

const slotIn = (graph: SceneGraph, root: string) =>
  expectDefined(graph.flattenTree(root).find(({ node }) => slotPropertyId(node))?.node, 'slot')

function slotComponent(graph: SceneGraph, page: string, name: string): SceneNode {
  const property = `prop:${name}`
  const component = graph.createNode('COMPONENT', page, {
    name,
    width: 100,
    height: 100,
    componentPropertyDefinitions: [{ id: property, name: 'Body', type: 'SLOT', defaultValue: '' }]
  })
  graph.createNode('FRAME', component.id, {
    name: `${name} body`,
    width: 80,
    height: 80,
    componentPropertyReferences: [{ propertyId: property, field: 'SLOT_CONTENT' }]
  })
  return component
}

function instanceOf(graph: SceneGraph, component: SceneNode, parent: string, name: string) {
  const instance = expectDefined(graph.createInstance(component.id, parent))
  graph.updateNode(instance.id, { name })
  return instance
}

/**
 * Inner has a slot with a Default layer. Outer holds an instance of it through `depth` components,
 * and the page holds Use, an instance of Outer, beside a Free layer and an Item component.
 */
function authored(depth = 1): Editor {
  const editor = openEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const inner = slotComponent(graph, page, 'Inner')
  const body = expectDefined(graph.getChildren(inner.id).at(0))
  graph.createNode('RECTANGLE', body.id, { name: 'Default', width: 10, height: 10 })
  let held = inner
  for (let level = depth; level > 0; level--) {
    const holder = graph.createNode('COMPONENT', page, {
      name: level === 1 ? 'Outer' : `Outer ${level}`,
      width: 200,
      height: 200
    })
    instanceOf(graph, held, holder.id, `Held ${level}`)
    held = holder
  }
  instanceOf(graph, held, page, 'Use')
  graph.createNode('RECTANGLE', page, { name: 'Free', width: 7, height: 7 })
  graph.createNode('COMPONENT', page, { name: 'Item', width: 20, height: 20 })
  return editor
}

async function save(graph: SceneGraph): Promise<{ bytes: Uint8Array; records: SlotRecord[] }> {
  const bytes = await exportFigFile(graph)
  return { bytes, records: parseFigBuffer(bytes.slice().buffer).nodeChanges }
}

const open = (bytes: Uint8Array) => parseFigFile(bytes.slice().buffer)

const editorFor = async (editor: Editor): Promise<Editor> =>
  openEditor({ graph: await open((await save(editor.graph)).bytes) })

function assignedContent(assignments: SlotAssignment[] = []): string[] {
  return assignments.flatMap(({ varValue }) => {
    const guid = varValue?.value?.slotContentIdValue?.guid
    return guid ? [guidToString(guid)] : []
  })
}

const contentFrames = (records: SlotRecord[]) =>
  records.flatMap((record) =>
    record.isSlotContent && record.guid ? [guidToString(record.guid)] : []
  )

/** Every slot content frame a record assigns, on itself or through an override. */
const allAssignedContent = (records: SlotRecord[]) =>
  records.flatMap((record) => [
    ...assignedContent(record.componentPropAssignments),
    ...(record.symbolData?.symbolOverrides ?? []).flatMap((override) =>
      assignedContent(override.componentPropAssignments)
    )
  ])

function expectEachContentWrittenOnce(records: SlotRecord[], filled: number): void {
  const ids = records.flatMap((record) => (record.guid ? [guidToString(record.guid)] : []))
  expect(ids).toHaveLength(new Set(ids).size)
  expect(contentFrames(records)).toHaveLength(filled)
  expect(allAssignedContent(records).toSorted()).toEqual(contentFrames(records).toSorted())
}

const shownIn = (graph: SceneGraph, instance = 'Use') => {
  const slot = slotIn(graph, find(graph, firstPage(graph), instance).id)
  return graph.flattenTree(slot.id).map(({ node }) => node.name)
}

const draw = (editor: Editor, slot: SceneNode, name = 'Drawn') =>
  editor.createShape('RECTANGLE', 0, 0, 10, 10, slot.id, name)

const WAYS: Array<{
  way: string
  fill: (editor: Editor, slot: SceneNode) => unknown
  shown: string[]
}> = [
  { way: 'a shape drawn in it', fill: draw, shown: ['Default', 'Drawn'] },
  {
    way: 'a layer dragged into it',
    fill: (editor, slot) =>
      editor.reparentNodes([find(editor.graph, firstPage(editor.graph), 'Free').id], slot.id),
    shown: ['Default', 'Free']
  },
  {
    way: 'a layer pasted into it',
    fill: async (editor, slot) => {
      editor.select([find(editor.graph, firstPage(editor.graph), 'Free').id])
      const { snapshot } = await editor.prepareCopy()
      editor.select([slot.id])
      await editor.pasteSnapshot(expectDefined(snapshot))
    },
    shown: ['Default', 'Free']
  },
  {
    way: 'an instance added to it',
    fill: (editor, slot) =>
      editor.addInstanceToSlot(slot.id, find(editor.graph, firstPage(editor.graph), 'Item').id),
    shown: ['Default', 'Item']
  },
  {
    way: 'a layer a plugin appends',
    fill: (editor, slot) => {
      const api = new FigmaAPI(editor.graph)
      const target = api.getNodeById(slot.id)
      if (!target || !('appendChild' in target)) throw new Error('Missing slot')
      target.appendChild(Object.assign(api.createRectangle(), { name: 'Appended' }))
    },
    shown: ['Default', 'Appended']
  },
  {
    way: 'its default content edited, then a shape drawn',
    fill: (editor, slot) => {
      const [content] = editor.graph.getChildren(slot.id)
      editor.updateNodeWithUndo(content.id, { opacity: 0.5 }, 'Opacity')
      draw(editor, slot)
    },
    shown: ['Default', 'Drawn']
  },
  { way: 'nothing left in it', fill: (editor, slot) => editor.clearSlot(slot.id), shown: [] },
  {
    way: 'a drawn shape undone and redone',
    fill: (editor, slot) => {
      draw(editor, slot)
      editor.undo.undo()
      editor.undo.redo()
    },
    shown: ['Default', 'Drawn']
  }
]

describe('a slot filled inside a nested instance', () => {
  for (const { way, fill, shown } of WAYS) {
    for (const source of ['new', 'opened'] as const) {
      test(`opens again with ${way}, in a document that is ${source}`, async () => {
        const editor = source === 'new' ? authored() : await editorFor(authored())
        await fill(
          editor,
          slotIn(editor.graph, find(editor.graph, firstPage(editor.graph), 'Use').id)
        )
        expect(shownIn(editor.graph)).toEqual(shown)

        const first = await save(editor.graph)
        expectEachContentWrittenOnce(first.records, 1)
        const reopened = await open(first.bytes)
        expect(shownIn(reopened)).toEqual(shown)

        // Without its archive the export encodes every record again.
        releaseFigPopulationWorker(reopened)
        const second = await save(reopened)
        expectEachContentWrittenOnce(second.records, 1)
        expect(shownIn(await open(second.bytes))).toEqual(shown)
      })
    }
  }

  // Figma writes the override on the nested instance with a content frame of its own (#1270).
  test.each([1, 2])('is an override at the path of the instance %i deep', async (depth) => {
    const editor = authored(depth)
    const { graph } = editor
    draw(editor, slotIn(graph, find(graph, firstPage(graph), 'Use').id))
    const { records } = await save(graph)
    const guidOf = (name: string) =>
      guidToString(expectDefined(records.find((record) => record.name === name)?.guid, name))
    const use = expectDefined(records.find((record) => record.name === 'Use'))
    const assigning = (use.symbolData?.symbolOverrides ?? []).filter(
      (override) => assignedContent(override.componentPropAssignments).length > 0
    )
    expect(assigning).toHaveLength(1)
    expect(assigning[0].guidPath?.guids.map(guidToString)).toEqual(
      Array.from({ length: depth }, (_, index) => guidOf(`Held ${index + 1}`))
    )
    expect(assignedContent(assigning[0].componentPropAssignments)).toEqual(contentFrames(records))
    expect(use.componentPropAssignments).toBeUndefined()
  })

  test('keeps the content of each instance apart', async () => {
    const editor = authored()
    const { graph } = editor
    const page = firstPage(graph)
    const other = instanceOf(graph, find(graph, page, 'Outer'), page, 'Other')
    draw(editor, slotIn(graph, find(graph, page, 'Use').id), 'One')
    draw(editor, slotIn(graph, other.id), 'Two')
    const { bytes, records } = await save(graph)
    expectEachContentWrittenOnce(records, 2)
    const reopened = await open(bytes)
    expect(shownIn(reopened, 'Use')).toEqual(['Default', 'One'])
    expect(shownIn(reopened, 'Other')).toEqual(['Default', 'Two'])
  })

  test('stays filled when another page is edited before its page loads', async () => {
    const editor = authored()
    const { graph } = editor
    const [first] = graph.getPages()
    const second = graph.addPage('Second')
    const use = instanceOf(graph, find(graph, first.id, 'Outer'), second.id, 'Far')
    draw(editor, slotIn(graph, use.id))
    const opened = await open((await save(graph)).bytes)
    opened.updateNode(find(opened, firstPage(opened), 'Free').id, { width: 70 })
    const { bytes, records } = await save(opened)
    expectEachContentWrittenOnce(records, 1)
    const reopened = await open(bytes)
    const page = expectDefined(reopened.getPages().find(({ name }) => name === 'Second'))
    populateFigPage(reopened, page.id)
    const slot = slotIn(reopened, find(reopened, page.id, 'Far').id)
    expect(reopened.getChildren(slot.id).map(({ name }) => name)).toEqual(['Default', 'Drawn'])
  })
})

describe('an instance that is the default content of a slot', () => {
  function withLeafInDefault() {
    const editor = openEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const leaf = slotComponent(graph, page, 'Leaf')
    const card = slotComponent(graph, page, 'Card')
    instanceOf(graph, leaf, expectDefined(graph.getChildren(card.id).at(0)).id, 'Leaf copy')
    const use = instanceOf(graph, card, page, 'Use')
    return { editor, graph, use }
  }

  test.each([
    { claimed: false, filled: 1, shown: ['Leaf copy', 'Leaf body', 'In leaf'] },
    { claimed: true, filled: 2, shown: ['Leaf copy', 'Leaf body', 'In leaf', 'Beside'] }
  ])(
    'keeps what fills its own slot, the outer slot edited: $claimed',
    async ({ claimed, filled, shown }) => {
      const { editor, graph, use } = withLeafInDefault()
      if (claimed) draw(editor, slotIn(graph, use.id), 'Beside')
      draw(editor, slotIn(graph, find(graph, use.id, 'Leaf copy').id), 'In leaf')
      const { bytes, records } = await save(graph)
      expectEachContentWrittenOnce(records, filled)
      expect(shownIn(await open(bytes)).toSorted()).toEqual(shown.toSorted())
    }
  )

  test('writes its text value on its record and as a claim on itself', async () => {
    const editor = openEditor()
    const { graph } = editor
    const page = editor.state.currentPageId
    const leaf = graph.createNode('COMPONENT', page, {
      name: 'Leaf',
      componentPropertyDefinitions: [
        { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Before' }
      ]
    })
    graph.createNode('TEXT', leaf.id, {
      name: 'Label',
      text: 'Before',
      componentPropertyReferences: [{ propertyId: 'prop:label', field: 'TEXT' }]
    })
    const card = slotComponent(graph, page, 'Card')
    instanceOf(graph, leaf, slotIn(graph, card.id).id, 'Leaf copy')
    const use = instanceOf(graph, card, page, 'Use')
    draw(editor, slotIn(graph, use.id))
    const copy = find(graph, use.id, 'Leaf copy')
    editor.setInstanceComponentProperty(copy.id, 'prop:label', 'After')

    const { bytes, records } = await save(graph)
    const leafGuid = expectDefined(records.find(({ name }) => name === 'Leaf')?.guid)
    const [content] = contentFrames(records)
    const written = expectDefined(
      records.find(
        ({ name, parentIndex }) =>
          name === 'Leaf copy' && parentIndex && guidToString(parentIndex.guid) === content
      )
    )
    const claim = written.symbolData?.symbolOverrides?.find(
      ({ guidPath }) => guidPath?.guids.map(guidToString).join('/') === guidToString(leafGuid)
    )
    const texts = (assignments: SlotAssignment[] = []) =>
      assignments.map(({ varValue }) => varValue?.value?.textValue)
    expect(texts(written.componentPropAssignments)).toEqual(['After'])
    expect(texts(claim?.componentPropAssignments)).toEqual(['After'])
    const reopened = await open(bytes)
    expect(find(reopened, find(reopened, firstPage(reopened), 'Use').id, 'Label').text).toBe(
      'After'
    )
  })
})

test('a slot filled inside a nested instance pastes from the Figma clipboard', async () => {
  const editor = authored()
  const { graph } = editor
  const use = find(graph, firstPage(graph), 'Use')
  draw(editor, slotIn(graph, use.id))
  editor.select([use.id])
  const { html } = await editor.prepareCopy()
  const target = openEditor()
  await target.pasteFromHTML(html)
  expect(shownIn(target.graph)).toEqual(['Default', 'Drawn'])
})
