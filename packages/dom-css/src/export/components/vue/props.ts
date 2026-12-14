import { es } from '@open-pencil/emit'

import type { ComponentModel } from '../model'

const identifier = (name: string) => es.identifier(name)

const PROPS = es.parseModule('withDefaults(defineProps<$Props>(), $defaults)')
const REQUIRED_PROPS = es.parseModule('defineProps<$Props>()')
const NAMED_PROPS = es.parseModule('const $name = withDefaults(defineProps<$Props>(), $defaults)')

function propsType(component: ComponentModel): es.SyntaxNode {
  const members: [string, es.SyntaxNode, boolean][] = component.props.map((prop) => [
    prop.name,
    es.stringUnionType(prop.options),
    true
  ])
  if (component.invalid) members.unshift(['invalid', es.parseType('boolean'), true])
  if (component.disabled) members.unshift(['disabled', es.parseType('boolean'), true])
  // A group's item always stands for a value, which has no default.
  if (component.valueProp) members.unshift(['value', es.parseType('string'), false])
  for (const text of component.texts) members.push([text.name, es.parseType('string'), true])
  for (const prop of component.booleans) members.push([prop.name, es.parseType('boolean'), true])
  return es.objectType(members)
}

/** Whether any prop has a default to give: a flag, a variant, a text, or a boolean. */
export const hasDefaults = (component: ComponentModel) =>
  component.disabled ||
  component.invalid ||
  component.props.length > 0 ||
  component.texts.length > 0 ||
  component.booleans.length > 0

/** The props' declaration, kept as `name` when the script reads them. */
export function propsDeclaration(component: ComponentModel, name: string | null): es.SyntaxNode[] {
  const $Props = propsType(component)
  if (!hasDefaults(component)) return es.fill(REQUIRED_PROPS, { $Props }).body
  const $defaults = propsDefaults(component)
  return name
    ? es.fill(NAMED_PROPS, { $name: identifier(name), $Props, $defaults }).body
    : es.fill(PROPS, { $Props, $defaults }).body
}

function propsDefaults(component: ComponentModel): es.SyntaxNode {
  return es.object([
    ...(component.disabled ? [['disabled', es.parseExpression('false')] as const] : []),
    ...(component.invalid ? [['invalid', es.parseExpression('false')] as const] : []),
    ...component.props.map((prop) => [prop.name, es.string(prop.default)] as const),
    ...component.texts.map((text) => [text.name, es.string(text.default)] as const),
    ...component.booleans.map(
      (prop) => [prop.name, es.parseExpression(String(prop.default))] as const
    )
  ])
}
