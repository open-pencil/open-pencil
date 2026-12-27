import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const LIGHT = { r: 1, g: 1, b: 1, a: 1 }
const DARK = { r: 0, g: 0, b: 0, a: 1 }
const BLUE = { r: 0, g: 0, b: 1, a: 1 }

function themed() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const theme = graph.createCollection('Theme')
  const light = theme.defaultModeId
  const dark = expectDefined(graph.createMode(theme.id, 'Dark'), 'dark mode')
  const blue = expectDefined(graph.createMode(theme.id, 'Blue'), 'blue mode')
  const fill = graph.createVariable('Fill', 'COLOR', theme.id, LIGHT)
  fill.valuesByMode[dark] = DARK
  fill.valuesByMode[blue] = BLUE
  return { graph, page, theme, light, dark, blue, fill }
}

// Figma keeps a layer's explicit mode when the mode is removed and resolves the layer as if it set
// none (live-verified: under a parent on Blue it resolves to Blue, and its bound fill turns blue).
describe('a layer set to a removed mode', () => {
  test('keeps the mode and resolves from its parent', () => {
    const { graph, page, theme, dark, blue, fill } = themed()
    const parent = graph.createNode('FRAME', page.id, { variableModes: { [theme.id]: blue } })
    const child = graph.createNode('RECTANGLE', parent.id, { variableModes: { [theme.id]: dark } })

    graph.removeMode(theme.id, dark)

    expect(graph.getNode(child.id)?.variableModes).toEqual({ [theme.id]: dark })
    expect(graph.getNodeVariableModeId(child.id, theme.id)).toBe(blue)
    expect(graph.resolveColorVariableForNode(child.id, fill.id)).toEqual(BLUE)
  })

  test('resolves to the collection default with no mode above it', () => {
    const { graph, page, theme, light, dark } = themed()
    const frame = graph.createNode('FRAME', page.id, { variableModes: { [theme.id]: dark } })

    graph.removeMode(theme.id, dark)

    expect(graph.getNodeVariableModeId(frame.id, theme.id)).toBe(light)
  })

  test('on a page resolves the page to the collection default', () => {
    const { graph, page, theme, light, dark } = themed()
    graph.updateNode(page.id, { variableModes: { [theme.id]: dark } })
    const frame = graph.createNode('FRAME', page.id)

    graph.removeMode(theme.id, dark)

    expect(graph.getNodeVariableModeId(frame.id, theme.id)).toBe(light)
  })

  // Live-verified: an instance layer overridden to a removed mode resolves from its own parents,
  // not from its component layer's mode.
  test('in an instance resolves from the instance, not from its component layer', () => {
    const { graph, page, theme, light, dark, blue } = themed()
    const component = graph.createNode('COMPONENT', page.id, { width: 100, height: 100 })
    graph.createNode('FRAME', component.id, { variableModes: { [theme.id]: blue } })
    const instance = expectDefined(graph.createInstance(component.id, page.id), 'instance')
    const layer = expectDefined(instance.childIds[0], 'instance layer')
    graph.updateNode(layer, { variableModes: { [theme.id]: dark } })

    graph.removeMode(theme.id, dark)

    expect(graph.getNodeVariableModeId(layer, theme.id)).toBe(light)
  })

  test('of a collection the document does not hold keeps resolving to it', () => {
    const { graph, page } = themed()
    const frame = graph.createNode('FRAME', page.id, {
      variableModes: { 'library-theme': 'night' }
    })

    expect(graph.getNodeVariableModeId(frame.id, 'library-theme')).toBe('night')
  })
})
