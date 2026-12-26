import { parseFontStyle } from '../font-style'
import type { CharacterStyleOverride, SceneNode, VariableValue } from '../types'

/** The fields whose bindings resolve to a value other than a number. */
export const VALUE_BINDING_FIELDS = ['text', 'visible', 'fontFamily', 'fontStyle'] as const
export type ValueBindingField = (typeof VALUE_BINDING_FIELDS)[number]

const VALUE_BINDING_RESULTS: Readonly<Record<ValueBindingField, readonly (keyof SceneNode)[]>> = {
  text: ['text'],
  visible: ['visible'],
  fontFamily: ['fontFamily', 'opticalSizeFromFontSize'],
  fontStyle: ['fontStyle', 'fontWeight', 'italic']
}

/** Every field `resolvedValueBindings` may write for these bindings. */
export function valueBindingResults(fields: readonly ValueBindingField[]): (keyof SceneNode)[] {
  return fields.flatMap((field) => VALUE_BINDING_RESULTS[field])
}

type Face = Pick<
  CharacterStyleOverride,
  'fontFamily' | 'fontStyle' | 'fontWeight' | 'italic' | 'opticalSizeFromFontSize'
>

/**
 * What changes in `held`'s face when its family and style show these variable values. Another
 * family has other optical sizes, so a size set for the old one no longer applies.
 */
export function boundFace(
  held: Face,
  family: VariableValue | undefined,
  style: VariableValue | undefined
): Face {
  const face: Face = {}
  if (typeof family === 'string' && family && family !== held.fontFamily) {
    face.fontFamily = family
    face.opticalSizeFromFontSize = true
  }
  if (typeof style === 'string' && style && style !== held.fontStyle) {
    const { weight, italic } = parseFontStyle(style)
    Object.assign(face, { fontStyle: style, fontWeight: weight, italic })
  }
  return face
}
