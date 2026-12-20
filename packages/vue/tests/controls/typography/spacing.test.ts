import { describe, expect, test } from 'bun:test'

import { compact } from 'es-toolkit/array'
import { computed } from 'vue'

import { createEditor } from '@open-pencil/core'
import { expectDefined } from '@open-pencil/test-support/assert'

import { createTypographyActions } from '#vue/controls/typography/actions'

function styledTextInInstance() {
  const editor = createEditor()
  const page = editor.state.currentPageId
  const component = editor.graph.createNode('COMPONENT', page, { width: 200, height: 100 })
  editor.graph.createNode('TEXT', component.id, {
    text: 'One\nTwo',
    paragraphSpacing: 4,
    textStyleId: 'linked-style',
    textParagraphs: [{ listType: 'NONE', indentation: 0, paragraphSpacing: 25 }]
  })
  const instance = expectDefined(editor.graph.createInstance(component.id, page), 'instance')
  const text = expectDefined(editor.graph.getChildren(instance.id).at(0), 'text in the instance')
  editor.select([text.id])
  const actions = createTypographyActions({
    editor,
    nodes: computed(() => compact([editor.graph.getNode(text.id)])),
    activeFormatting: computed(() => []),
    supports: () => true,
    options: {}
  })
  /** Everything a spacing drag may touch on the text and on the instance that holds it. */
  const read = () => {
    const node = expectDefined(editor.graph.getNode(text.id), 'text')
    return structuredClone({
      paragraphSpacing: node.paragraphSpacing,
      paragraphs: node.textParagraphs,
      textStyleId: node.textStyleId,
      editedFields: node.source.editedFields,
      overrides: editor.graph.getNode(instance.id)?.instanceOverrides
    })
  }
  return { editor, text, actions, read }
}

describe('paragraph spacing edits', () => {
  for (const editing of [false, true]) {
    test(`a cancelled drag leaves nothing behind ${editing ? 'while text is edited' : 'on a layer'}`, () => {
      const { editor, text, actions, read } = styledTextInInstance()
      try {
        if (editing) editor.startTextEditing(text.id)
        const before = read()
        actions.previewParagraphSpacing('paragraphSpacing', 12)
        actions.previewParagraphSpacing('paragraphSpacing', 16)
        expect(read()).not.toEqual(before)
        actions.cancelParagraphSpacing()
        expect(read()).toEqual(before)
        expect(editor.undo.canUndo).toBe(false)
      } finally {
        editor.dispose()
      }
    })
  }

  test('a finished drag is one undo step, back to the style and the paragraphs', () => {
    const { editor, actions, read } = styledTextInInstance()
    try {
      const { paragraphSpacing, paragraphs, textStyleId } = read()
      actions.previewParagraphSpacing('paragraphSpacing', 12)
      actions.setParagraphSpacing('paragraphSpacing', 16)
      expect(read()).toMatchObject({ paragraphSpacing: 16, textStyleId: null })
      editor.undo.undo()
      expect(read()).toMatchObject({ paragraphSpacing, paragraphs, textStyleId })
      expect(editor.undo.canUndo).toBe(false)
    } finally {
      editor.dispose()
    }
  })
})
