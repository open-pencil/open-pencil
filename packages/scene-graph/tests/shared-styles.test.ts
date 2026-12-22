import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { sharedStylePatch, styleDetachmentChanges } from '@open-pencil/scene-graph/shared-styles'

function styledText() {
  const graph = new SceneGraph()
  return graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Label',
    textStyleId: 'style:text',
    fillStyleId: 'style:fill'
  })
}

// Live-verified in Figma: a text style gives the whole text its paragraph spacing, paragraph
// indent, and list spacing, and setting one on a styled text leaves the style.
describe('an edit to a text style field', () => {
  test.each(['paragraphSpacing', 'paragraphIndent', 'listSpacing'] as const)(
    'of %s leaves the text style and keeps the fill style',
    (field) => {
      expect(styleDetachmentChanges(styledText(), { [field]: 3 })).toEqual({
        [field]: 3,
        textStyleId: null
      })
    }
  )

  test('of leadingTrim leaves the text style and keeps the fill style', () => {
    expect(styleDetachmentChanges(styledText(), { leadingTrim: 'CAP_HEIGHT' })).toEqual({
      leadingTrim: 'CAP_HEIGHT',
      textStyleId: null
    })
  })

  test('that names the style too keeps it', () => {
    const changes = { fontSize: 20, textStyleId: 'style:other' }
    expect(styleDetachmentChanges(styledText(), changes)).toEqual(changes)
  })
})

test('a text taking a text style takes its leading trim', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const style = graph.createNode('TEXT', page, { leadingTrim: 'CAP_HEIGHT' })
  const target = graph.createNode('TEXT', page, { text: 'Label' })
  expect(sharedStylePatch(graph, 'text', target, 'style:text', style)).toMatchObject({
    leadingTrim: 'CAP_HEIGHT'
  })
})
