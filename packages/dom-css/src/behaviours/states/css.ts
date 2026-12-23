import { CORNER_SHAPE_SUPPORT, splitSupported } from '#dom-css/supports'
import type {
  DesignDocument,
  DesignElement,
  DesignNode,
  DesignStyleDeclaration
} from '#dom-css/types'
import cssesc from 'cssesc'
import { compact, partition, sortBy } from 'es-toolkit/array'

import { collapseAnimations, collapseKeyframes, type Primitives } from './collapse'
import { allElements, holdsLayer } from './layers'
import { layerClassNames, propAttribute } from './names'
import type { StateCondition, StateElement, StateNode, StateStyles } from './types'

export interface StateStylesheet {
  /** The merged markup, each layer carrying its class and no inline style. */
  document: DesignDocument
  css: string
}

/** A CSS string for an attribute selector's value. */
const quoted = (value: string) => cssesc(value, { quotes: 'double', wrap: true })

/** A field whose input or textarea shows text rather than its placeholder. */
export const FILLED = ':has(:is(input, textarea):not(:placeholder-shown))'

/** The selector part a condition adds to the control's root. */
export function conditionSelector(condition: StateCondition): string {
  if (condition.type === 'state') return `[data-state=${quoted(condition.value)}]`
  if (condition.type === 'disabled') return '[data-disabled]'
  if (condition.type === 'invalid')
    return condition.enabled ? '[data-invalid]:not([data-disabled])' : '[data-invalid]'
  if (condition.type === 'filled') return FILLED
  if (condition.type === 'prop')
    return `[${propAttribute(condition.name)}=${quoted(condition.value)}]`
  const valid = condition.valid ? ':not([data-invalid])' : ''
  if (condition.state === 'focus')
    return `${condition.within ? ':focus-within' : ':focus-visible'}${valid}`
  // A disabled control keeps its disabled look under the pointer.
  return `${condition.state === 'hover' ? ':hover' : ':active'}:not([data-disabled])${valid}`
}

/**
 * Where a rule tests the layer its state is on: around the styled layer, the layer itself, or
 * inside it, which the styled layer is tested to hold, as a trigger frame its button.
 */
function testedLayer(
  element: StateElement,
  tested: StateElement | undefined,
  parts: { on: string; when: string; own: string; pseudo: string }
): string {
  const { on, when, own, pseudo } = parts
  if (tested && holdsLayer(element, tested)) return `${own}:has(.${on}${when})${pseudo}`
  return ` .${on}${when}${tested === element ? '' : own}${pseudo}`
}

function designNode(node: StateNode, classes: Map<StateElement, string>): DesignNode {
  if (node.type === 'text') return node
  const className = compact([node.attrs.class, classes.get(node)]).join(' ')
  const element: DesignElement = {
    type: 'element',
    tagName: node.tagName,
    attrs: { ...node.attrs, class: className },
    children: node.children.map((child) => designNode(child, classes)),
    shader: node.shader,
    ...(node.lottie !== undefined && { lottie: node.lottie })
  }
  return element
}

/**
 * The state styles as a stylesheet with a readable class per layer. A rule with more
 * conditions comes later and has a more specific selector, so a combined variant wins over
 * each of its parts. The sheet is built with the CSS object model, which rejects an invalid
 * selector and prints the declarations. A sliding layer's keyframes follow, naming the height
 * the `primitives` it is built on give it.
 */
export async function stateStylesToCSS(
  styles: StateStyles,
  primitives: Primitives = 'reka'
): Promise<StateStylesheet> {
  const classes = layerClassNames(styles)
  const portal = new Set(styles.portal ? allElements(styles.portal) : [])
  const rules: { order: number; selector: string; style: DesignStyleDeclaration }[] = []
  const hidden: string[] = []
  for (const [element, className] of classes) {
    // A portal's layers are not inside the root, so they are selected from the portal.
    const scope = styles.portal && portal.has(element) ? styles.portal : styles.root
    const rootClass = classes.get(scope) ?? ''
    const own = element === scope ? '' : ` .${className}`
    if (Object.keys(element.base).length > 0)
      rules.push({ order: 0, selector: `.${rootClass}${own}`, style: element.base })
    for (const rule of element.rules) {
      const on = rule.on && rule.on !== scope && classes.get(rule.on)
      // A layer that is tested carries the state; the root keeps carrying the variant props.
      const [stated, rooted] = on
        ? partition(rule.conditions, (condition) => condition.type === 'state')
        : [rule.conditions, []]
      const when = stated.map(conditionSelector).join('')
      const pseudo = rule.pseudo ? `::${rule.pseudo}` : ''
      const tested = on
        ? testedLayer(element, rule.on, { on, when, own, pseudo })
        : `${when}${own}${pseudo}`
      rules.push({
        order: rule.conditions.length,
        selector: `.${rootClass}${rooted.map(conditionSelector).join('')}${tested}`,
        style: rule.style
      })
    }
    const slides = collapseAnimations(element, className)
    for (const { state, animation } of slides) {
      const selector = `.${rootClass}${own}[data-state=${quoted(state)}]`
      rules.push({ order: 0, selector, style: { animation } })
    }
    // Important, so that once it has closed no rule for a combination of variants shows it
    // again; written as text, since the object model takes no priority with a value.
    if (slides.length > 0) hidden.push(`.${rootClass}${own}[hidden] { display: none !important; }`)
  }
  const sheet = await writableStyleSheet()
  const after = new Map<number, string>()
  for (const rule of sortBy(rules, [(item) => item.order])) {
    const { plain, supported } = splitSupported(rule.style)
    const index = sheet.insertRule(`${rule.selector} {}`)
    for (const [property, value] of Object.entries(plain)) sheet.setProperty(index, property, value)
    // Written by hand: a browser without `corner-shape`, as the desktop app's may be, drops it
    // from its object model. The rule above has proven the selector.
    const declarations = Object.entries(supported).map(([name, value]) => `${name}: ${value};`)
    if (declarations.length > 0)
      after.set(
        index,
        `@supports ${CORNER_SHAPE_SUPPORT} { ${rule.selector} { ${declarations.join(' ')} } }`
      )
  }
  return {
    document: { type: 'document', children: [designNode(styles.root, classes)] },
    css: [
      ...sheet.rules().flatMap((rule, index) => compact([rule, after.get(index)])),
      ...hidden,
      // Fixed text with the layer's class and a gap's length, which need no object model.
      ...collapseKeyframes(styles, primitives)
    ].join('\n')
  }
}

/** A stylesheet rules are inserted into and printed from. */
interface WritableStyleSheet {
  /** Parses `rule` at the end, throwing on an invalid selector, and returns its index. */
  insertRule(rule: string): number
  setProperty(index: number, property: string, value: string): void
  /** Each rule as CSS writes it, in order. */
  rules(): string[]
}

/**
 * The browser's own CSS object model where there is one, and otherwise `@acemir/cssom`, loaded
 * only when a stylesheet is written. That package's browser build only defines a global and
 * exports nothing, so a browser bundle cannot use it.
 */
async function writableStyleSheet(): Promise<WritableStyleSheet> {
  if (typeof globalThis.CSSStyleSheet === 'function') {
    const sheet = new globalThis.CSSStyleSheet()
    return {
      insertRule: (rule) => sheet.insertRule(rule, sheet.cssRules.length),
      setProperty: (index, property, value) => {
        const rule = sheet.cssRules[index]
        if (rule instanceof CSSStyleRule) rule.style.setProperty(property, value)
      },
      rules: () => Array.from(sheet.cssRules, (rule) => rule.cssText)
    }
  }
  const { CSSStyleSheet } = await import('@acemir/cssom')
  const sheet = new CSSStyleSheet()
  return {
    insertRule: (rule) => sheet.insertRule(rule, sheet.cssRules.length),
    setProperty: (index, property, value) =>
      sheet.cssRules[index]?.style.setProperty(property, value),
    rules: () => Array.from(sheet.cssRules, (rule) => rule.cssText)
  }
}
