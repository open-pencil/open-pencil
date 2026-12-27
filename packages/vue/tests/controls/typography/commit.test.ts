import { expect, test } from 'bun:test'

import { compact } from 'es-toolkit/array'
import { computed } from 'vue'

import { createEditor } from '@open-pencil/core'
import { pixelLength } from '@open-pencil/scene-graph/text'

import { createTypographyActions } from '#vue/controls/typography/actions'

test('a commit that previewed nothing adds no undo step', () => {
  const editor = createEditor()
  try {
    const { id } = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Note',
      textDecoration: 'UNDERLINE',
      textUnderlineOffset: pixelLength(2.5)
    })
    const actions = createTypographyActions({
      editor,
      nodes: computed(() => compact([editor.graph.getNode(id)])),
      activeFormatting: computed(() => []),
      supports: () => true,
      options: {}
    })
    actions.commitProp('textUnderlineOffset', null, null)
    expect(editor.undo.canUndo).toBe(false)

    actions.updateProp('textUnderlineOffset', pixelLength(4))
    actions.commitProp('textUnderlineOffset', null, null)
    editor.undoAction()
    expect(editor.graph.getNode(id)?.textUnderlineOffset).toEqual(pixelLength(2.5))
  } finally {
    editor.dispose()
  }
})
