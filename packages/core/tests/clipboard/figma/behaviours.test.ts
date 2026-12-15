import { afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import {
  emptyBehaviour,
  guessInteractionStates,
  missingBindings,
  readBehaviour
} from '@open-pencil/scene-graph/behaviours'
import { expectDefined } from '@open-pencil/test-support/assert'

setDefaultTimeout(60_000)

beforeAll(async () => {
  await initCodec()
})

const editors: Editor[] = []

/** An editor the test's end disposes of. */
function openEditor(): Editor {
  const editor = createEditor()
  editors.push(editor)
  return editor
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/**
 * A text field set whose properties and duration variable carry the ids the editor gives new
 * ones (`prop:…`, `var:…`), which no record can keep as its GUID, with an instance of a variant.
 */
function textFieldSet() {
  const editor = openEditor()
  const pageId = editor.state.currentPageId
  const motion = editor.graph.createCollection('Motion')
  editor.graph.addVariable({
    id: 'var:fast',
    name: 'Duration/Fast',
    type: 'TIMING',
    collectionId: motion.id,
    valuesByMode: { [motion.defaultModeId]: 0.15 },
    description: '',
    hiddenFromPublishing: false
  })
  const set = editor.graph.createNode('COMPONENT_SET', pageId, {
    name: 'Field',
    componentPropertyDefinitions: [
      {
        id: 'prop:filled',
        name: 'Filled',
        type: 'VARIANT',
        defaultValue: 'No',
        variantOptions: ['No', 'Yes']
      },
      {
        id: 'prop:interaction',
        name: 'Interaction',
        type: 'VARIANT',
        defaultValue: 'Default',
        variantOptions: ['Default', 'Focus']
      },
      { id: 'prop:value', name: 'Value', type: 'TEXT', defaultValue: 'Email' }
    ]
  })
  for (const filled of ['No', 'Yes'])
    for (const interaction of ['Default', 'Focus']) {
      const variant = editor.graph.createNode('COMPONENT', set.id, {
        name: `Filled=${filled}, Interaction=${interaction}`,
        componentPropertyValues: { Filled: filled, Interaction: interaction }
      })
      editor.graph.createNode('TEXT', variant.id, {
        text: 'Email',
        componentPropertyReferences: [{ propertyId: 'prop:value', field: 'TEXT' }]
      })
    }
  editor.setBehaviour(set.id, {
    ...emptyBehaviour('textField'),
    texts: { value: { propertyId: 'prop:value' } },
    booleans: { filled: { propertyId: 'prop:filled', on: 'Yes', off: 'No' } },
    states: guessInteractionStates('textField', 'prop:interaction', ['Default', 'Focus']),
    transition: { duration: 0.15, easing: { easing: 'OUT_CUBIC' }, durationVariableId: 'var:fast' }
  })
  const variant = expectDefined(editor.graph.getNode(set.childIds[0] ?? ''), 'variant')
  const instance = editor.graph.createInstance(variant.id, pageId)
  return { editor, set, instance: expectDefined(instance, 'instance') }
}

/** The pasted set's behaviour, after pasting `html` into a new editor. */
async function pastedBehaviour(html: string) {
  const target = openEditor()
  await target.pasteFromHTML(html)
  const owner = expectDefined(
    [...target.graph.getAllNodes()].find((node) => node.type === 'COMPONENT_SET'),
    'pasted set'
  )
  const behaviour = expectDefined(readBehaviour(owner), 'pasted behaviour')
  const fast = [...target.graph.variables.values()].find((item) => item.name === 'Duration/Fast')
  return { graph: target.graph, owner, behaviour, fast }
}

// The copy gives the editor's property and variable ids GUIDs, as a save does, so a pasted
// behaviour names its set's properties and its duration variable by the ids the paste gives them.
describe('a copied behaviour follows its properties and variables to their GUIDs', () => {
  test('a copied set', async () => {
    const { editor, set } = textFieldSet()
    const html = expectDefined(await buildFigmaClipboardHTML([set], editor.graph), 'html')
    const { graph, owner, behaviour, fast } = await pastedBehaviour(html)
    expect(missingBindings(graph, owner, behaviour)).toEqual([])
    expect(behaviour.transition?.durationVariableId).toBe(expectDefined(fast, 'variable').id)
    // The document keeps its own ids.
    expect(readBehaviour(editor.graph.getNode(set.id) ?? set)?.texts.value.propertyId).toBe(
      'prop:value'
    )
  })

  test('the set an instance brings', async () => {
    const { editor, instance } = textFieldSet()
    const html = expectDefined(await buildFigmaClipboardHTML([instance], editor.graph), 'html')
    const { graph, owner, behaviour, fast } = await pastedBehaviour(html)
    expect(missingBindings(graph, owner, behaviour)).toEqual([])
    expect(behaviour.transition?.durationVariableId).toBe(expectDefined(fast, 'variable').id)
  })
})
