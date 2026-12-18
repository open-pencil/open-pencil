import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

test('a text that grows with its new text inside an instance keeps that size as layout’s, not as an override', () => {
  const editor = createEditor()
  try {
    const { graph } = editor
    const page = editor.state.currentPageId
    const component = graph.createNode('COMPONENT', page, { width: 200, height: 40 })
    graph.createNode('TEXT', component.id, {
      text: 'Hi',
      fontSize: 16,
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })
    const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
    const label = expectDefined(graph.getChildren(instance.id)[0], 'label')
    const before = label.width

    editor.updateNodeWithUndo(label.id, { text: 'A much longer label' })

    const grown = expectDefined(graph.getNode(label.id), 'label').width
    expect(grown).toBeGreaterThan(before)
    expect(hasInstanceOverride(graph, label.id, 'text')).toBe(true)
    expect(hasInstanceOverride(graph, label.id, 'width')).toBe(false)
    expect(hasInstanceOverride(graph, label.id, 'height')).toBe(false)

    // A component edit elsewhere leaves the size the text measures itself at.
    graph.updateNode(component.id, { opacity: 0.5 })
    graph.syncInstances(component.id)
    expect(graph.getNode(label.id)?.width).toBe(grown)
  } finally {
    editor.dispose()
  }
})
