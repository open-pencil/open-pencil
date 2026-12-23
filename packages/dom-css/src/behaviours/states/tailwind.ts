import { splitWhitespace, SUPPORTED_VARIANT } from '#dom-css/export/html'
import { splitSupported } from '#dom-css/supports'
import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { compact } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { twirl } from 'twirlwind'

import { appendAll } from '@open-pencil/std/arrays'

import { collapseAnimations } from './collapse'
import { allElements, holdsLayer } from './layers'
import { cssName, layerClassNames, propAttribute } from './names'
import type { StateCondition, StateElement, StateNode, StateStyles } from './types'

export interface StateTailwindOptions {
  /** Custom properties declared in `@theme`; a `var()` naming one becomes its utility. */
  themeVariables?: readonly string[]
}

/** A value inside a variant: bare when it is a plain word, else quoted with spaces as `_`. */
const variantValue = (value: string) =>
  /^[\w-]+$/.test(value) ? value : `"${value.replace(/\s/g, '_').replace(/"/g, '\\"')}"`

/**
 * The variant a condition adds. On the root it tests the root itself; below it, it tests the
 * root through its named group, so a control nested in another reacts only to its own root.
 */
function variant(condition: StateCondition, group: string | null, held = false): string {
  const on = (name: string) => {
    // A layer that holds the tested one tests it inside, as a trigger frame its button.
    if (held) return `has-${name}:`
    return group ? `group-${name}/${group}:` : `${name}:`
  }
  if (condition.type === 'state') return on(`data-[state=${variantValue(condition.value)}]`)
  if (condition.type === 'disabled') return on('data-disabled')
  if (condition.type === 'invalid')
    return `${condition.enabled ? on('not-data-disabled') : ''}${on('data-invalid')}`
  if (condition.type === 'filled') return on('has-[:is(input,textarea):not(:placeholder-shown)]')
  if (condition.type === 'prop') {
    const attribute = propAttribute(condition.name).slice('data-'.length)
    return on(`data-[${attribute}=${variantValue(condition.value)}]`)
  }
  const valid = condition.valid ? on('not-data-invalid') : ''
  if (condition.state === 'focus')
    return `${valid}${on(condition.within ? 'focus-within' : 'focus-visible')}`
  // A disabled control keeps its disabled look under the pointer.
  return `${on('not-data-disabled')}${valid}${on(condition.state === 'hover' ? 'hover' : 'active')}`
}

/** Options for writing utilities, and whether to read the declarations each one writes. */
type WrittenOptions = StateTailwindOptions & { declarations?: boolean }

/** A declaration a utility writes. */
export interface UtilityDeclaration {
  property: string
  value: string
}

/**
 * A utility a layer takes, behind its variants, with the declarations it writes when asked for,
 * so a caller can tell which utilities set the same property.
 */
export interface StateUtility {
  /** The utility with its variants, such as `hover:bg-white`. */
  className: string
  /** The utility alone, such as `bg-white`. */
  bare: string
  /** Its variants, such as `hover:`. */
  prefix: string
  /**
   * Its variants with those of the lifted props it was kept apart by, as Tailwind styling
   * writes it, such as `data-[size=large]:hover:`.
   */
  withProps: string
  /** The declarations it writes, several for one folding longhands such as `p-0`; none for a group's name or when not asked for. */
  declarations: UtilityDeclaration[]
}

/** A group's name, which writes no declaration. */
const groupName = (name: string): StateUtility => ({
  className: `group/${name}`,
  bare: `group/${name}`,
  prefix: '',
  withProps: '',
  declarations: []
})

const cssText = (style: DesignStyleDeclaration) =>
  Object.entries(style)
    .map(([property, value]) => `${property}: ${value}`)
    .join('; ')

const classesOf = (style: DesignStyleDeclaration, options: StateTailwindOptions) => {
  const css = cssText(style)
  return css
    ? splitWhitespace(twirl(css, { theme: { variables: options.themeVariables ?? [] } }))
    : []
}

/**
 * The declarations each class writes: those without which twirl no longer writes it, as a class
 * folding several longhands, such as `p-0` for four sides, goes when any of them does.
 */
function writtenBy(
  style: DesignStyleDeclaration,
  classes: readonly string[],
  options: StateTailwindOptions
): Map<string, UtilityDeclaration[]> {
  const written = new Map(classes.map((name) => [name, [] as UtilityDeclaration[]]))
  for (const [property, value] of Object.entries(style)) {
    const without = new Set(classesOf(omit(style, [property]), options))
    for (const name of classes)
      if (!without.has(name)) written.get(name)?.push({ property, value: String(value) })
  }
  return written
}

const important = ({ className, bare, ...utility }: StateUtility): StateUtility => ({
  ...utility,
  className: `${className}!`,
  bare: `${bare}!`
})

function utilities(
  style: DesignStyleDeclaration,
  options: WrittenOptions,
  prefix = '',
  withProps = prefix
): StateUtility[] {
  const { plain, supported } = splitSupported(style)
  const behind = (declared: DesignStyleDeclaration, condition: string) => {
    const classes = classesOf(declared, options)
    const written = options.declarations ? writtenBy(declared, classes, options) : null
    return classes.map((utility) => ({
      className: `${prefix}${condition}${utility}`,
      bare: utility,
      prefix: `${prefix}${condition}`,
      withProps: `${withProps}${condition}`,
      declarations: written?.get(utility) ?? []
    }))
  }
  return [...behind(plain, ''), ...behind(supported, SUPPORTED_VARIANT)]
}

/** What each element's utilities are written against. */
interface Groups {
  /** The control's root group. */
  root: string
  /** A named group for each layer other than the root whose state a rule tests. */
  anchors: Map<StateElement, string>
  /** The layer rendered outside the root, which carries the root's variant props itself. */
  portal?: StateElement
}

/** The group a rule's conditions test from `node`, or null when they test `node` itself. */
function testedGroup(
  node: StateElement,
  on: StateElement | undefined,
  groups: Groups,
  isRoot: boolean
): string | null {
  if (on) return on === node ? null : (groups.anchors.get(on) ?? null)
  return isRoot ? null : groups.root
}

/** A variant prop a rule tests, which a generated component may choose its classes by itself. */
export type PropCondition = Extract<StateCondition, { type: 'prop' }>

/** A layer's utilities, with those of rules testing lifted props kept apart by those props. */
export interface ElementUtilities {
  /** Its group names, its rest style, and every rule that tests no lifted prop. */
  base: StateUtility[]
  /** The rules that test lifted props: the props, and the rule's other variants on each utility. */
  byProps: { props: PropCondition[]; utilities: StateUtility[] }[]
}

/** The utilities a layer takes: its group names, its rest style, and each rule behind its variants. */
function elementUtilities(
  node: StateElement,
  groups: Groups,
  isRoot: boolean,
  options: WrittenOptions,
  lifted: (condition: PropCondition) => boolean,
  /** The layer's class name, which a sliding layer's keyframes are named after. */
  className: string
): ElementUtilities {
  const anchor = groups.anchors.get(node)
  const base = [
    ...(isRoot ? [groupName(groups.root)] : []),
    ...(anchor ? [groupName(anchor)] : []),
    ...utilities(node.base, options)
  ]
  const byProps: ElementUtilities['byProps'] = []
  for (const rule of node.rules) {
    const group = testedGroup(node, rule.on, groups, isRoot)
    const held = !!rule.on && holdsLayer(node, rule.on)
    // A layer that is tested carries the state; the root keeps carrying the variant props.
    const props =
      rule.on && rule.on !== groups.portal ? testedGroup(node, undefined, groups, isRoot) : group
    const isLifted = (condition: StateCondition): condition is PropCondition =>
      condition.type === 'prop' && lifted(condition)
    const tested = rule.conditions.filter(isLifted)
    const prefixOf = (conditions: StateCondition[]) =>
      [
        ...conditions.map((condition) =>
          condition.type === 'state' ? variant(condition, group, held) : variant(condition, props)
        ),
        ...(rule.pseudo
          ? [rule.pseudo === 'placeholder' ? 'placeholder:' : `[&::${rule.pseudo}]:`]
          : [])
      ].join('')
    const ruled = utilities(
      rule.style,
      options,
      prefixOf(rule.conditions.filter((condition) => !isLifted(condition))),
      prefixOf(rule.conditions)
    )
    if (tested.length === 0) appendAll(base, ruled)
    else byProps.push({ props: tested, utilities: ruled })
  }
  const slides = collapseAnimations(node, className)
  for (const { state, animation } of slides)
    appendAll(base, utilities({ animation }, options, `data-[state=${state}]:`))
  // Hidden once it has closed, whatever `display` it has: important, since a rule under two
  // props outranks the attribute where Tailwind's preflight is not there to say so.
  if (slides.length > 0)
    appendAll(base, utilities({ display: 'none' }, options, '[&[hidden]]:').map(important))
  return { base, byProps }
}

function designNode(node: StateNode, classes: Map<StateElement, string>): DesignNode {
  if (node.type === 'text') return node
  return {
    type: 'element',
    tagName: node.tagName,
    attrs: {
      ...node.attrs,
      class: compact([
        ...(node.attrs.class ? splitWhitespace(node.attrs.class) : []),
        classes.get(node)
      ]).join(' ')
    },
    children: node.children.map((child) => designNode(child, classes)),
    shader: node.shader,
    ...(node.lottie !== undefined && { lottie: node.lottie })
  }
}

/** The layers rules test other than the root, each named after the root's group. */
function anchorGroups(root: StateElement, group: string): Map<StateElement, string> {
  const anchors = new Map<StateElement, string>()
  const visit = (node: StateNode) => {
    if (node.type === 'text') return
    for (const rule of node.rules)
      if (rule.on && !anchors.has(rule.on)) anchors.set(rule.on, `${group}-${anchors.size + 1}`)
    for (const child of node.children) visit(child)
  }
  visit(root)
  return anchors
}

/**
 * Each element's Tailwind utilities for the state styles, rest utilities first, with the rules
 * that test a lifted prop kept apart rather than behind its `data-*` variant.
 */
export function stateTailwindUtilities(
  styles: StateStyles,
  options: StateTailwindOptions & { lifted?: (condition: PropCondition) => boolean } = {}
): Map<StateElement, ElementUtilities> {
  const root = cssName(styles.name, 'component')
  const groups = { root, anchors: anchorGroups(styles.root, root), portal: styles.portal }
  const lifted = options.lifted ?? (() => false)
  // Only a caller that lifts props merges the utilities, and needs what each one writes.
  const written = { ...options, declarations: options.lifted !== undefined }
  // Read only to name keyframes, so only a set that slides a layer pays for it.
  const slides = allElements(styles.root).some((element) => element.collapses)
  const classes = slides ? layerClassNames(styles) : new Map<StateElement, string>()
  const found = new Map<StateElement, ElementUtilities>()
  const visit = (node: StateNode, isRoot: boolean) => {
    if (node.type === 'text') return
    found.set(
      node,
      elementUtilities(node, groups, isRoot, written, lifted, classes.get(node) ?? '')
    )
    for (const child of node.children) visit(child, false)
  }
  visit(styles.root, true)
  return found
}

/**
 * Each element's Tailwind utilities for the state styles: rest utilities, and each variant's
 * changes behind the variants that show it. More stacked variants make a more specific
 * selector, so a combined variant wins over each of its parts.
 */
export function stateTailwindClasses(
  styles: StateStyles,
  options: StateTailwindOptions = {}
): Map<StateElement, string> {
  const classes = new Map<StateElement, string>()
  for (const [element, { base }] of stateTailwindUtilities(styles, options))
    classes.set(element, base.map((utility) => utility.className).join(' '))
  return classes
}

/** The state styles as Tailwind utilities on each element of the merged markup. */
export function stateStylesToTailwind(
  styles: StateStyles,
  options: StateTailwindOptions = {}
): DesignDocument {
  const classes = stateTailwindClasses(styles, options)
  return { type: 'document', children: [designNode(styles.root, classes)] }
}
