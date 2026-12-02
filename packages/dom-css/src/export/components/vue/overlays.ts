import { es, vue } from '@open-pencil/emit'

import type { ComponentElement, ComponentModel } from '../model'
import { overlayPart, overlayWrappers, type OverlayWrapper } from '../overlays'

/** A select's chosen value, which its root binds two ways beside whether it is open. */
export const SELECT_VALUE = 'value'

/** What a wrapper binds: the root's open state and a select's value, the trigger's child. */
function wrapperAttributes(wrapper: OverlayWrapper, component: ComponentModel): vue.VueAttribute[] {
  if (wrapper === 'trigger') return [vue.bound('as-child', es.parseExpression('true'))]
  if (wrapper !== 'root' || !component.model) return []
  const select = component.kind === 'select'
  return [
    vue.model(es.identifier(component.model), 'open'),
    ...(select ? [vue.model(es.identifier(SELECT_VALUE))] : []),
    ...(select && component.disabled ? [vue.bound('disabled', es.identifier('disabled'))] : [])
  ]
}

/**
 * One of an overlay's elements inside the Reka parts that go around it, which render no element
 * of their own, adding each to the components the template uses.
 */
export function inOverlayParts(
  node: ComponentElement,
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
 * Where Reka opens the content beside the trigger, as the design draws it there. A select's
 * content opens beside its trigger only placed as a popper; by default it covers the trigger.
 */
export function contentPlacement(
  node: ComponentElement,
  component: ComponentModel
): vue.VueAttribute[] {
  const placement = component.overlay?.placement
  if (node.part !== 'content' || !placement) return []
  return [
    ...(component.kind === 'select' ? [vue.attribute('position', 'popper')] : []),
    vue.attribute('side', placement.side),
    ...(placement.sideOffset > 0
      ? [vue.bound('side-offset', es.number(placement.sideOffset))]
      : []),
    ...(placement.align ? [vue.attribute('align', placement.align)] : [])
  ]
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
