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

describe('the view go to main component shows', () => {
  /** An instance far from its component, with the view at `zoom` on a canvas Figma measured. */
  function viewAt(zoom: number, width: number, height: number) {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id, {
      name: 'Button',
      x: 3000,
      y: 2500,
      width,
      height
    })
    const instance = graph.createInstance(component.id, page.id)
    if (!instance) throw new Error('Expected instance')
    // The canvas Figma's probe showed with its panels open.
    const editor = createEditor({ graph, getViewportSize: () => ({ width: 891, height: 911 }) })
    editors.push(editor)
    editor.state.zoom = zoom
    editor.select([instance.id])
    return { editor, component }
  }

  // Zoom before, component size, and the zoom Figma showed after (live, Figma desktop).
  test.each([
    [0.5, 200, 100, 1],
    [0.1, 200, 100, 1],
    [1.5, 200, 100, 1.5],
    [2, 200, 100, 2],
    [2, 600, 400, 791 / 600],
    [4, 600, 400, 791 / 600],
    [1, 3000, 2000, 791 / 3000]
  ])('at %p fits a %p×%p component as Figma does', async (zoom, width, height, shown) => {
    const { editor, component } = viewAt(zoom, width, height)

    await editor.goToMainComponent()

    expect([...editor.state.selectedIds]).toEqual([component.id])
    expect(editor.state.zoom).toBeCloseTo(shown, 4)
  })
})
