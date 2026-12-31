import { afterEach, describe, expect, test } from 'bun:test'

import {
  ASSIGNED_LOOK,
  badgeLook,
  badgeSet,
  DEFAULT_LOOK,
  MAIN_LOOK,
  named
} from '#core-tests/helpers/fig/badge-set'
import {
  disposeCardEditors,
  firstPage,
  layerNamed,
  openEditor,
  reopen,
  slotOf
} from '#core-tests/helpers/slot-card'

import type { Editor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { detachInstance, isInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { claimSlotContent, slotScope } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeCardEditors)

type SetPlace = 'the page' | 'the main component’s slot'

/** A component `name` with a slot, on the page. */
function addSlotted(graph: SceneGraph, name: string, propertyId: string, x: number) {
  const component = graph.createNode('COMPONENT', firstPage(graph), {
    name,
    x,
    width: 400,
    height: 400,
    componentPropertyDefinitions: [{ id: propertyId, name: 'Slot', type: 'SLOT', defaultValue: '' }]
  })
  const slot = graph.createNode('FRAME', component.id, {
    name: `${name} slot`,
    width: 300,
    height: 300,
    componentPropertyReferences: [{ propertyId, field: 'SLOT_CONTENT' }]
  })
  return { component, slot }
}

/**
 * The badge set opened from a file, with an instance `Use` of a component with a slot, in the slot
 * of `Host use`.
 */
async function openBadgesWithSlot(place: SetPlace): Promise<Editor> {
  const graph = badgeSet()
  const panel = addSlotted(graph, 'Panel', '50:1', 1000)
  const host = addSlotted(graph, 'Host', '50:2', 2000)
  graph.createNode('RECTANGLE', panel.slot.id, { name: 'Base', width: 10, height: 10 })
  if (place === 'the main component’s slot') {
    graph.reparentNode(named(graph, 'Badge').id, panel.slot.id)
  }
  graph.createInstance(host.component.id, firstPage(graph), { name: 'Host use', x: 3000 })
  const use = expectDefined(graph.createInstance(panel.component.id, firstPage(graph)), 'use')
  graph.updateNode(use.id, { name: 'Use' })
  claimSlot(graph, 'Host use')
  graph.reparentNode(use.id, slotOf(graph, 'Host use').id)
  return openEditor(await reopen(graph))
}

function claimSlot(graph: SceneGraph, name: string): void {
  const scope = slotScope(graph, slotOf(graph, name).id)
  if (scope.kind !== 'slot') {
    throw new Error('expected a slot')
  }
  claimSlotContent(graph, scope)
}

async function pasteIntoSlot(editor: Editor, layerId: string): Promise<void> {
  editor.select([layerId])
  const snapshot = expectDefined((await editor.prepareCopy()).snapshot, 'snapshot')
  editor.select([slotOf(editor.graph).id])
  await editor.pasteSnapshot(snapshot)
}

const fancyIn = (graph: SceneGraph, rootId: string) =>
  graph
    .flattenTree(rootId)
    .map(({ node }) => node)
    .filter((node) => graph.getMainComponent(node.id)?.name === 'Kind=Fancy')

/** What every instance of the variant inside `Use` shows. */
function shownInUse(graph: SceneGraph) {
  return fancyIn(graph, layerNamed(graph, 'Use').id).map((node) => {
    const [label, dot] = graph.getChildren(node.id)
    return { type: node.type, label: label.text, dot: dot.visible }
  })
}

const DEFAULT = { type: 'INSTANCE' as const, label: DEFAULT_LOOK.label, dot: DEFAULT_LOOK.dot }

const EDITS: [string, SetPlace, number, (editor: Editor) => void | Promise<void>][] = [
  [
    'a pasted variant',
    'the page',
    1,
    (editor) => pasteIntoSlot(editor, named(editor.graph, 'Kind=Fancy').id)
  ],
  [
    'a shown variant pasted beside itself',
    'the main component’s slot',
    2,
    (editor) =>
      pasteIntoSlot(
        editor,
        layerNamed(editor.graph, 'Kind=Fancy', layerNamed(editor.graph, 'Use').id).id
      )
  ],
  [
    'a duplicated set',
    'the main component’s slot',
    2,
    (editor) => {
      editor.select([layerNamed(editor.graph, 'Badge', layerNamed(editor.graph, 'Use').id).id])
      editor.duplicateSelected()
    }
  ],
  [
    'the first edit of the slot',
    'the main component’s slot',
    1,
    (editor) => {
      editor.select([layerNamed(editor.graph, 'Base', layerNamed(editor.graph, 'Use').id).id])
      editor.deleteSelected()
    }
  ],
  [
    'a script’s clone',
    'the main component’s slot',
    2,
    (editor) => {
      const { graph } = editor
      const shown = layerNamed(graph, 'Kind=Fancy', layerNamed(graph, 'Use').id)
      expectDefined(new FigmaAPI(graph).getNodeById(shown.id), 'shown').clone()
    }
  ],
  [
    'a detach inside another instance',
    'the main component’s slot',
    1,
    (editor) => {
      detachInstance(editor.graph, layerNamed(editor.graph, 'Use').id)
    }
  ]
]

describe('a variant with content of its own in a slot', () => {
  test.each(EDITS)('shows the defaults as an instance: %s', async (_, place, count, edit) => {
    const editor = await openBadgesWithSlot(place)
    const { graph } = editor
    const expected = Array.from({ length: count }, () => DEFAULT)
    const expectDefaults = (document: SceneGraph) => {
      expect(shownInUse(document)).toEqual(expected)
      expect(badgeLook(document, 'Default use')).toEqual(DEFAULT_LOOK)
      expect(document.getChildren(named(document, 'Kind=Fancy').id)[0].text).toBe(MAIN_LOOK.label)
    }

    await edit(editor)
    expectDefaults(graph)
    expect(
      [...graph.getAllNodes()].filter(
        ({ id, componentPropertyReferences }) =>
          isInstanceLayerId(id) && componentPropertyReferences.some(({ ownContent }) => ownContent)
      )
    ).toEqual([])

    const [label] = graph.getChildren(named(graph, 'Kind=Fancy').id)
    editor.updateNodeWithUndo(label.id, { opacity: 0.9 })
    editor.flushComponentSync()
    expectDefaults(graph)
    editor.undoAction()
    editor.redoAction()
    editor.flushComponentSync()
    expectDefaults(graph)
    expectDefaults(await reopen(graph))
  })

  test('keeps what the instance changed in it once the slot is edited', async () => {
    const editor = await openBadgesWithSlot('the main component’s slot')
    const { graph } = editor
    const useId = layerNamed(graph, 'Use').id
    const [label] = graph.getChildren(layerNamed(graph, 'Kind=Fancy', useId).id)
    editor.updateNodeWithUndo(label.id, { text: ASSIGNED_LOOK.label })
    editor.flushComponentSync()
    editor.select([layerNamed(graph, 'Base', useId).id])
    editor.deleteSelected()
    const expected = [{ ...DEFAULT, label: ASSIGNED_LOOK.label }]
    expect(shownInUse(graph)).toEqual(expected)
    editor.undoAction()
    editor.redoAction()
    expect(shownInUse(graph)).toEqual(expected)
    expect(shownInUse(await reopen(graph))).toEqual(expected)
  })

  test('a set an older build left in the slot is saved as instances that show the defaults', async () => {
    const { graph } = await openBadgesWithSlot('the page')
    claimSlot(graph, 'Use')
    graph.reparentNode(named(graph, 'Badge').id, slotOf(graph).id)
    const opened = await reopen(graph)
    expect(shownInUse(opened)).toEqual([DEFAULT])
    const [instance] = fancyIn(opened, layerNamed(opened, 'Use').id)
    const main = expectDefined(opened.getMainComponent(instance.id), 'main')
    expect(opened.getChildren(main.id)[0].text).toBe(MAIN_LOOK.label)
  })
})
