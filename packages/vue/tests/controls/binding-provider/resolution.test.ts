import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

import { resolveEffectiveBindingValue } from '#vue/controls/binding-provider/resolution'

const editor = createEditor()
afterEach(() => editor.dispose())

test('a formula bound to a field is worked out in the layer’s mode, not left unresolved', () => {
  const page = editor.graph.getPages()[0]
  if (!page) throw new Error('No page')
  const collection = editor.graph.createCollection('Theme')
  editor.graph.addMode(collection.id, 'roomy', 'Roomy')
  const spacing = editor.graph.createVariable('spacing', 'FLOAT', collection.id, 4)
  editor.updateVariableValue(spacing.id, 'roomy', 8)
  const wide = editor.graph.createVariable('spacing * 96', 'FLOAT', collection.id, 0)
  const formula = {
    expression: 'FORMULA' as const,
    type: 'FLOAT' as const,
    value: { operator: 'multiply' as const, operands: [{ aliasId: spacing.id }, 96] }
  }
  editor.updateVariableValue(wide.id, collection.defaultModeId, formula)
  editor.updateVariableValue(wide.id, 'roomy', formula)
  const plain = editor.graph.createNode('FRAME', page.id, {})
  const roomy = editor.graph.createNode('FRAME', page.id, {
    variableModes: { [collection.id]: 'roomy' }
  })

  expect(resolveEffectiveBindingValue(editor, wide.id, { nodeId: plain.id, path: 'width' })).toBe(
    384
  )
  expect(resolveEffectiveBindingValue(editor, wide.id, { nodeId: roomy.id, path: 'width' })).toBe(
    768
  )
})
