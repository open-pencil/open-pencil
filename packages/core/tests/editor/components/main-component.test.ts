import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

const editors: Array<ReturnType<typeof createEditor>> = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function documentWith(librarySource: boolean) {
  const graph = new SceneGraph()
  const shown = graph.getPages()[0]
  const definitions = graph.addPage('Definitions')
  const component = graph.createNode('COMPONENT', definitions.id, {
    name: 'Button',
    ...(librarySource
      ? {
          librarySource: {
            identity: { libraryId: 'design-system', assetKey: 'button', revisionId: 'r1' },
            sourceNodeId: 'source',
            readOnly: true
          }
        }
      : {})
  })
  const instance = graph.createInstance(component.id, shown.id)
  if (!instance) throw new Error('Expected instance')
  const editor = createEditor({ graph })
  editors.push(editor)
  editor.select([instance.id])
  return { editor, component, shown }
}

describe('go to main component', () => {
  test('selects the document’s own component on its page', async () => {
    const { editor, component } = documentWith(false)
    await editor.goToMainComponent()
    expect([...editor.state.selectedIds]).toEqual([component.id])
  })

  test('asks the host to open a library’s own file instead of its hidden copy', async () => {
    const { editor, component, shown } = documentWith(true)
    const requested: string[] = []
    editor.onEditorEvent('component:library-main-requested', (id) => requested.push(id))
    await editor.goToMainComponent()
    expect(requested).toEqual([component.id])
    expect(editor.state.currentPageId).toBe(shown.id)
  })
})
