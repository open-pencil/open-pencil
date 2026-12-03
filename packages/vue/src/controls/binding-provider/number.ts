import type { Editor } from '@open-pencil/core'
import type { VariableCollection } from '@open-pencil/scene-graph'
import { randomHex } from '@open-pencil/std/random'

import { useOpenPencilBindingProvider } from '#vue/controls/binding-provider/open-pencil'
import type { BindingTarget } from '#vue/controls/binding-provider/types'

import { prepareModeEdit } from './mode-edit'
import { resolveEffectiveBindingValue } from './resolution'

const FALLBACK_NUMBER_VARIABLE_NAME = 'New number'

/** The numeric fields and effect properties a number field binds to a variable. */
export type NumberBindingPath =
  | 'width'
  | 'height'
  | 'minWidth'
  | 'maxWidth'
  | 'minHeight'
  | 'maxHeight'
  | 'cornerRadius'
  | 'topLeftRadius'
  | 'topRightRadius'
  | 'bottomLeftRadius'
  | 'bottomRightRadius'
  | 'itemSpacing'
  | 'counterAxisSpacing'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'opacity'
  | 'fontSize'
  | 'fontWeight'
  | 'lineHeight'
  | 'letterSpacing'
  | 'paragraphSpacing'
  | 'paragraphIndent'
  | `effects/${number}/${'radius' | 'spread' | 'offsetX' | 'offsetY'}`

function numberCollection(editor: Editor): VariableCollection {
  const existing = editor
    .getCollections()
    .find((collection) =>
      collection.variableIds.some((variableId) => editor.getVariable(variableId)?.type === 'FLOAT')
    )
  if (existing) return existing

  const collection: VariableCollection = {
    id: `col:${randomHex(8)}`,
    name: 'Numbers',
    modes: [{ modeId: 'default', name: 'Mode 1' }],
    defaultModeId: 'default',
    variableIds: []
  }
  editor.addCollection(collection)
  return collection
}

export function createAndBindNumberVariable(
  editor: Editor,
  target: BindingTarget,
  value: number,
  name = FALLBACK_NUMBER_VARIABLE_NAME
) {
  const collection = numberCollection(editor)
  const id = `var:${randomHex(8)}`
  editor.addVariable({
    id,
    name: name.trim() || FALLBACK_NUMBER_VARIABLE_NAME,
    type: 'FLOAT',
    collectionId: collection.id,
    valuesByMode: Object.fromEntries(collection.modes.map((mode) => [mode.modeId, value])),
    description: '',
    hiddenFromPublishing: false
  })
  editor.bindVariable(target.nodeId, target.path, id)
}

function resolveNumber(editor: Editor, id: string, target?: BindingTarget) {
  const value = target
    ? resolveEffectiveBindingValue(editor, id, target)
    : editor.resolveNumberVariable(id)
  return typeof value === 'number' ? value : undefined
}

export function useNumberBindingProvider() {
  return useOpenPencilBindingProvider<number>({
    types: ['FLOAT'],
    resolve: resolveNumber,
    prepareEdit: (editor, id, target) =>
      prepareModeEdit(editor, id, target, () => resolveNumber(editor, id, target)),
    create: createAndBindNumberVariable
  })
}
