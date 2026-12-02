import { es, vue } from '@open-pencil/emit'

import type { ComponentElement, ComponentModel, ComponentNode } from '../model'
import {
  AS_CHILD,
  holdsItemText,
  overlayPart,
  overlayWrappers,
  placementAttributes,
  type OverlayWrapper
} from '../overlays'

/** A select's chosen value, which its root binds two ways beside whether it is open. */
export const SELECT_VALUE = 'value'

/**
 * What a wrapper binds: the root its open state and a select's value; the trigger, title, and
 * description render the element they hold.
 */
function wrapperAttributes(wrapper: OverlayWrapper, component: ComponentModel): vue.VueAttribute[] {
  if (AS_CHILD.has(wrapper)) return [vue.bound('as-child', es.parseExpression('true'))]
  if (wrapper !== 'root' || !component.model) return []
  const select = component.kind === 'select'
  return [
    vue.model(es.identifier(component.model), 'open'),
    ...(select ? [vue.model(es.identifier(SELECT_VALUE))] : []),
    ...(select && component.disabled ? [vue.bound('disabled', es.identifier('disabled'))] : [])
  ]
}

/**
 * One of an overlay's elements, or the component its trigger goes on, inside the Reka parts that
 * go around it, which render no element of their own, adding each to the components the
 * template uses.
 */
export function inOverlayParts(
  node: ComponentNode,
  component: ComponentModel,
  drawn: vue.VueElement,
  reka: Set<string>
): vue.VueElement {
  if (!component.overlay) return drawn
  return overlayWrappers(node, component.kind).reduceRight((child, wrapper) => {
    const { namespace, part } = overlayPart(component.kind, wrapper)
    reka.add(`${namespace}${part}`)
    return vue.element(`${namespace}${part}`, wrapperAttributes(wrapper, component), [child])
  }, drawn)
}

/**
 * Where Reka opens the content beside the trigger, as the design draws it there, chosen by the
 * variant prop that moves it. A select's content opens beside its trigger only placed as a
 * popper; by default it covers the trigger.
 */
export function contentPlacement(
  node: ComponentElement,
  component: ComponentModel
): vue.VueAttribute[] {
  const placement = placementAttributes(component)
  if (node.part !== 'content' || placement.length === 0) return []
  return [
    ...(component.kind === 'select' ? [vue.attribute('position', 'popper')] : []),
    ...placement.map(({ name, value }) => {
      const attribute = name === 'sideOffset' ? 'side-offset' : name
      if (typeof value === 'string') return vue.attribute(attribute, value)
      return vue.bound(attribute, typeof value === 'number' ? es.number(value) : value)
    })
  ]
}

/** A trigger frame that holds no button takes focus itself, as a button. */
export const focusAttributes = (node: ComponentElement): vue.VueAttribute[] =>
  node.focusable ? [vue.attribute('tabindex', '0'), vue.attribute('role', 'button')] : []

/**
 * A select item's content inside Reka's item text, which the trigger shows once the item is
 * chosen, where no one layer of it reads its words; other elements' content as it is.
 */
export function itemText(
  node: ComponentElement,
  component: ComponentModel,
  content: vue.VueNode[],
  reka: Set<string>
): vue.VueNode[] {
  if (!holdsItemText(node, component)) return content
  reka.add('SelectItemText')
  return [vue.element('SelectItemText', [], content)]
}

/** A select's value label: the chosen value, or the placeholder until one is chosen. */
export function selectValue(
  component: ComponentModel,
  className: string,
  reka: Set<string>
): vue.VueElement {
  reka.add('SelectValue')
  const placeholder = component.overlay?.placeholder
  return vue.element('SelectValue', [
    ...(placeholder ? [vue.attribute('placeholder', placeholder)] : []),
    vue.attribute('class', className)
  ])
}

const VALUE_MODEL = es.parseModule('const $model = defineModel<string>($name)')

/** A select's chosen value, which it binds two ways and starts without. */
export function overlayModels(component: ComponentModel): es.SyntaxNode[] {
  if (component.kind !== 'select') return []
  return es.fill(VALUE_MODEL, {
    $model: es.identifier(SELECT_VALUE),
    $name: es.string(SELECT_VALUE)
  }).body
}
