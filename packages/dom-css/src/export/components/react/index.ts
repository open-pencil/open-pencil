import { HEADING_RESET } from '#dom-css/behaviours/reset'
import { collapseKeyframes } from '#dom-css/behaviours/states/collapse'
import { stateStylesToCSS } from '#dom-css/behaviours/states/css'
import { reactAttribute } from '#dom-css/export/attributes'
import { claimName } from '#dom-css/export/storybook/names'
import { isShadowCarrier, SHADOW_CARRIER_ATTRIBUTE } from '#dom-css/shadow-carrier'
import dedent from 'dedent'
import { compact, partition } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { camelCase } from 'es-toolkit/string'

import { es, jsx } from '@open-pencil/emit'
import type { ShaderComponent } from '@open-pencil/scene-graph/shaders'

import { isAccordionHeader, needsOwnHeader } from '../groups'
import { reactLottie } from '../lottie'
import {
  FIELD_KINDS,
  type ComponentElement,
  type ComponentModel,
  type ComponentGenerator,
  type ComponentGeneratorOptions,
  type ComponentNode,
  type GeneratedKind
} from '../model'
import { motionDeclaration } from '../motion'
import { holdsItemText } from '../overlays'
import type { ComponentReference } from '../references'
import {
  drawnEffects,
  SHADER_CANVAS,
  shaderCSS,
  shaderEffectAttributes,
  shaderEffectName,
  shaderImport,
  type ShaderLayer
} from '../shaders'
import { componentClasses } from '../styling'
import { slotCall } from '../tailwind-variants'
import {
  ariaInvalid,
  INPUT_PROPS,
  INVALID_FLAG,
  inputElement,
  NUMBER_STATE,
  partAttributes,
  prepend,
  radixPlacement,
  STEPPERS
} from './fields'
import { contentPlacement, inOverlayParts, itemText, overlayDepth, selectValue } from './overlays'
import {
  PRIMITIVE,
  RADIX,
  radixImport,
  radixNamespaceImport,
  ROOT_ATTRIBUTES,
  SINGLE_PROPS
} from './radix'
import {
  classValue,
  drawing,
  elementLayers,
  moduleClass,
  numeric,
  type MarkupUses,
  type OwnClasses
} from './shared'
import { declaredNames, defaultOf, parameters, propsType, reactImport, valueArg } from './signature'
import {
  componentVariants,
  variantsDeclarations,
  type ComponentVariants
} from './tailwind-variants'

const HEADING_STYLE = jsx.container(
  es.object(
    Object.entries(HEADING_RESET).map(
      ([property, value]) => [camelCase(property), es.string(value)] as const
    )
  )
)

/** Several classes on one element, skipping a caller's that is absent. */
const CLASS_NAMES = es.parseExpression("$classes.filter(Boolean).join(' ')")

/** Whether a layer renders as a native button: a button's root, or a number field's stepper. */
const isNativeButton = (node: ComponentElement, kind: GeneratedKind) =>
  (kind === 'button' && node.part === 'root') ||
  !!node.focusable ||
  (kind === 'numberField' && node.part !== null && Object.hasOwn(STEPPERS, node.part))

/** A Radix primitive's part, a native button, or the design's tag. */
function tagOf(node: ComponentElement, kind: GeneratedKind): string {
  const radix = RADIX[kind]
  const part = node.part ? radix?.parts[node.part] : undefined
  if (radix && part) return `${PRIMITIVE(radix.namespace)}.${part}`
  return isNativeButton(node, kind) ? 'button' : node.tag
}

/** Whether a layer is drawn by a Radix primitive, which plays no motion of the design's. */
const isPrimitive = (node: ComponentElement, kind: GeneratedKind) =>
  Boolean(node.part && RADIX[kind]?.parts[node.part])

/**
 * A layer with motion as a Motion element of its tag, playing its keyframes on its frame's
 * timeline; a layer a Radix primitive draws keeps its tag.
 */
function motionElement(
  node: ComponentElement,
  uses: MarkupUses,
  /** Whether the element takes the caller's props, whose `style` the turn joins. */
  spreadsProps: boolean
): { tag: string; attributes: es.SyntaxNode[] } {
  const tag = tagOf(node, uses.kind)
  if (!node.motion || isPrimitive(node, uses.kind)) return { tag, attributes: [] }
  const { name, declaration, styled } = motionDeclaration(
    node.motion,
    node.className,
    `HTMLMotionProps<'${tag}'>`,
    uses.taken
  )
  uses.motions.push(declaration)
  // The caller's style keeps its own declarations, and the layer's turn joins them.
  const style = es.parseExpression(`({ ...props.style, ...${name}.style })`)
  return {
    tag: `motion.${tag}`,
    attributes: [
      jsx.spread(es.identifier(name)),
      ...(styled && spreadsProps ? [jsx.attribute('style', jsx.container(style))] : [])
    ]
  }
}

/**
 * `disabled || undefined`, so a native root sets `data-disabled` only while disabled: the prop
 * a number field or a select reads itself, or else the one passed on to the root.
 */
const disabledFlag = (kind: GeneratedKind) =>
  es.parseExpression(
    kind === 'numberField' || kind === 'select'
      ? 'disabled || undefined'
      : 'props.disabled || undefined'
  )

/** The Iconify component, named apart from any component the design calls `Icon`. */
const ICONIFY = 'IconifyIcon'

/** A reference's prop value: a bare name for true, `{false}`, or a string. */
function referenceValue(value: string | boolean): es.SyntaxNode | null {
  if (value === true) return null
  if (value === false) return jsx.container(jsx.literal(false))
  return jsx.stringValue(value)
}

function reference(node: ComponentReference, uses: MarkupUses, depth: number): es.SyntaxNode {
  uses.components.add(node.component)
  // An overlay's trigger may go on it, which then sits deeper.
  const at = depth + overlayDepth(node, uses.component)
  const drawn = drawing(
    jsx.element(
      node.component,
      [
        jsx.attribute('className', classValue(uses.classOf(node.className))),
        ...node.props.map((prop) => jsx.attribute(prop.name, referenceValue(prop.value))),
        // What it swaps in is the content of the component's prop for that property.
        ...(node.swaps ?? []).map((swap) =>
          jsx.attribute(
            swap.name,
            jsx.container(
              jsx.fragment(
                swap.content.map((child) => element(child, uses, at + 1)),
                at
              )
            )
          )
        ),
        ...(node.model ? [jsx.attribute(defaultOf(node.model), null)] : [])
      ],
      [],
      at
    ),
    node.layerId,
    uses
  )
  return inOverlayParts(node, uses.component, drawn, depth)
}

function element(node: ComponentNode, uses: MarkupUses, depth: number): es.SyntaxNode {
  if (node.type === 'text') return jsx.text(node.value)
  if (node.type === 'textProp') return jsx.container(es.identifier(node.name))
  if (node.type === 'reference') return reference(node, uses, depth)
  if (node.type === 'input') {
    // A select's label shows its value, where a field's input takes it.
    const input = uses.component.overlay ? selectValue : inputElement
    return drawing(input(node.className, uses, depth), node.layerId, uses)
  }
  if (node.type === 'icon') {
    uses.icons = true
    return drawing(
      jsx.element(
        ICONIFY,
        [
          jsx.attribute('icon', jsx.stringValue(node.icon)),
          jsx.attribute('className', classValue(uses.classOf(node.className)))
        ],
        [],
        depth
      ),
      node.layerId,
      uses
    )
  }
  return designElement(node, uses, depth)
}

/**
 * The design's own classes, the state styles' module class, and on the root the caller's,
 * which the spread would otherwise lose to the generated one.
 */
function classNameOf(node: ComponentElement, root: boolean, uses: MarkupUses): es.SyntaxNode {
  return uses.classOf(node.className, {
    own: node.attrs.class,
    caller: root ? es.parseExpression('props.className') : undefined
  })
}

/** A layer's generated class between its own and the caller's, skipping the caller's if absent. */
function joined(generated: es.SyntaxNode, { own, caller }: OwnClasses = {}): es.SyntaxNode {
  const classes = [...(own ? [es.string(own)] : []), generated, ...(caller ? [caller] : [])]
  const only = classes.length === 1 ? classes.at(0) : undefined
  return only ?? es.fill(CLASS_NAMES, { $classes: es.array(classes) })
}

/** How the markup writes a layer's `className`, as the component is styled. */
function classesOf(
  component: ComponentModel,
  options: ComponentGeneratorOptions,
  variants: ComponentVariants | null
): MarkupUses['classOf'] {
  if (variants)
    return (className, extra) => {
      const found = variants.tv.classOf(className)
      return 'slot' in found
        ? slotCall(
            variants.ui,
            found.slot,
            'className',
            compact([extra?.own && es.string(extra.own), extra?.caller])
          )
        : joined(es.string(found.utilities), extra)
    }
  if ((options.styling ?? 'css') === 'css')
    return (className, extra) => joined(moduleClass(className), extra)
  const classOf = componentClasses(component, options)
  return (className, extra) => joined(es.string(classOf(className)), extra)
}

/**
 * What a root fixes before the caller's props: a group's single choice and its start, and a
 * slider's or progress bar's range and the value it starts at.
 */
function rootAttributes(uses: MarkupUses): es.SyntaxNode[] {
  const { component } = uses
  const start = uses.choice?.default
  const { range } = component
  return [
    ...(ROOT_ATTRIBUTES[uses.kind] ?? []),
    // A choice starts on the design's option, which the caller's props can change.
    ...(start ? [jsx.attribute('defaultValue', jsx.stringValue(start))] : []),
    ...(range && uses.kind === 'slider'
      ? [
          jsx.attribute('defaultValue', jsx.container(es.array([es.number(range.default)]))),
          numeric('min', range.min),
          numeric('max', range.max),
          numeric('step', range.step)
        ]
      : []),
    ...(range && uses.kind === 'progress'
      ? [
          // Radix takes a value within its range, as the indicator draws one.
          jsx.attribute(
            'value',
            jsx.container(
              es.fill(es.parseExpression('Math.min($max, Math.max($min, value))'), {
                $min: es.number(range.min),
                $max: es.number(range.max)
              })
            )
          ),
          numeric('max', range.max)
        ]
      : [])
  ]
}

function bindingAttributes(
  node: ComponentElement,
  kind: GeneratedKind,
  native: boolean
): es.SyntaxNode[] {
  return node.bindings.flatMap((binding) => {
    if (binding.type === 'prop')
      return [jsx.attribute(binding.attribute, jsx.container(es.identifier(binding.prop.name)))]
    if (binding.type === 'invalid')
      return [
        // The root takes the caller's props before its bindings (`designElement`).
        ...(FIELD_KINDS.has(kind) ? [] : [ariaInvalid(true)]),
        jsx.attribute('data-invalid', jsx.container(INVALID_FLAG()))
      ]
    // Radix sets `data-disabled` on its own roots; a native root needs it for the styles.
    if (binding.type === 'disabled' && native)
      return [jsx.attribute('data-disabled', jsx.container(disabledFlag(kind)))]
    return []
  })
}

/** A shader playing behind its layer's content, with telemetry off, as every export has it. */
function shaderCanvas(shader: ShaderLayer, uses: MarkupUses, depth: number): es.SyntaxNode {
  const effect =
    (at: number) =>
    (component: ShaderComponent): es.SyntaxNode => {
      uses.shaders.add(component.type)
      const children = drawnEffects(component.children).map(effect(at + 1))
      return jsx.element(
        shaderEffectName(component.type),
        shaderEffectAttributes(component),
        children,
        at
      )
    }
  return jsx.element(
    SHADER_CANVAS,
    [
      jsx.attribute('className', classValue(uses.classOf(shader.className))),
      jsx.attribute('disableTelemetry', null)
    ],
    drawnEffects(shader.preset.components).map(effect(depth + 1)),
    depth
  )
}

/** Words alone stay on the element's line, where a line break would add a space. */
function wordsOnly(node: ComponentElement): boolean {
  const only = node.children.length === 1 ? node.children[0]?.type : undefined
  return !node.slot && !node.shader && (only === 'text' || only === 'textProp')
}

function designElement(node: ComponentElement, uses: MarkupUses, depth: number): es.SyntaxNode {
  const kind = uses.kind
  const root = node.part === 'root'
  const native = root && !(node.part && RADIX[kind]?.parts[node.part])
  const attributes = [
    ...(isNativeButton(node, kind) ? [jsx.attribute('type', jsx.stringValue('button'))] : []),
    ...(root ? rootAttributes(uses) : []),
    // The root passes the caller's props on, such as `checked` or `onClick`, unless its input
    // takes them.
    ...(root && !INPUT_PROPS[kind] ? [jsx.spread(es.identifier('props'))] : []),
    ...(node.value === undefined ? [] : [jsx.attribute('value', jsx.stringValue(node.value))]),
    ...(node.disabled ? [jsx.attribute('disabled', null)] : []),
    ...Object.entries(omit(node.attrs, ['class', SHADOW_CARRIER_ATTRIBUTE])).map(([name, value]) =>
      jsx.attribute(reactAttribute(name), jsx.stringValue(value))
    ),
    ...partAttributes(node, uses),
    ...contentPlacement(node, uses.component),
    // The heading around the trigger keeps its level but not its own margins.
    ...(isAccordionHeader(node, kind) ? [jsx.attribute('style', HEADING_STYLE)] : []),
    jsx.attribute('className', classValue(classNameOf(node, root, uses))),
    ...bindingAttributes(node, kind, native),
    ...uses.lottie.ref(node)
  ]
  const played = motionElement(node, uses, root && !INPUT_PROPS[kind])
  const inline = wordsOnly(node)
  // An overlay's Radix parts that render no element go around the design's.
  const at = depth + overlayDepth(node, uses.component)
  const shader = node.shader ? [shaderCanvas(node.shader, uses, at + 1)] : []
  const drawn = drawing(
    jsx.element(
      played.tag,
      [...attributes, ...played.attributes],
      [...shader, ...designChildren(node, uses, at)],
      at,
      inline
    ),
    node.layerId,
    uses
  )
  const wrapped = inOverlayParts(node, uses.component, drawn, depth)
  // A swapped instance is the caller's content when there is some, else the design's layer.
  const shown = node.swap ? LOGICAL('??', es.identifier(node.swap), wrapped) : wrapped
  if (node.shownBy) return whenShown(node.shownBy, shown)
  return node.swap ? jsx.container(shown) : wrapped
}

function designChildren(node: ComponentElement, uses: MarkupUses, at: number): es.SyntaxNode[] {
  const kind = uses.kind
  const wrapsText = holdsItemText(node, uses.component)
  const [carriers, layers] = partition(node.children, isShadowCarrier)
  const slotted =
    node.part === 'root' && isPrimitive(node, kind) && !INPUT_PROPS[kind] && carriers.length > 0
  const childDepth = at + (wrapsText ? 2 : 1) + (slotted ? 1 : 0)
  const drawnCarriers = carriers.map((child) => element(child, uses, at + 1))
  // Radix puts an accordion item's trigger in a header, which carries the heading level: the
  // header the design draws, or one put around it where the design draws none.
  const content = layers.map((child) =>
    needsOwnHeader(child, kind, uses.component.tree)
      ? jsx.element(
          `${PRIMITIVE('Accordion')}.Header`,
          [jsx.attribute('style', HEADING_STYLE)],
          [element(child, uses, childDepth + 1)],
          childDepth
        )
      : element(child, uses, childDepth)
  )
  // A select item's content goes in Radix's item text, a level deeper.
  const items = wrapsText ? [itemText(content, at + 1)] : content
  const drawnLayers = [
    ...(node.slot ? [slotContent(node.slot, content, childDepth)] : items),
    ...callerChildren(node, kind)
  ]
  return [...drawnCarriers, ...(slotted ? [slottable(drawnLayers, uses, at + 1)] : drawnLayers)]
}

// Radix's `asChild` takes one child; a `Slottable` names it, and the shadows join its children.
function slottable(children: es.SyntaxNode[], uses: MarkupUses, depth: number): es.SyntaxNode {
  uses.slotAlias ??= claimName(PRIMITIVE('Slot'), uses.taken)
  return jsx.element(`${uses.slotAlias}.Slottable`, [], children, depth)
}

function callerChildren(node: ComponentElement, kind: GeneratedKind): es.SyntaxNode[] {
  const passesProps = node.part === 'root' && !INPUT_PROPS[kind]
  const holdsOnlyCarriers =
    node.children.length > 0 && node.children.every(isShadowCarrier) && !node.slot && !node.shader
  return passesProps && holdsOnlyCarriers
    ? [jsx.container(es.member(es.identifier('props'), 'children'))]
    : []
}

const LOGICAL = (operator: '&&' | '??', left: es.SyntaxNode, right: es.SyntaxNode) => ({
  type: 'LogicalExpression',
  operator,
  left,
  right
})

/** `{content ?? <>…</>}`: what the caller passes for a slot, or the design's content. */
function slotContent(slot: string, children: es.SyntaxNode[], depth: number): es.SyntaxNode {
  return jsx.container(LOGICAL('??', es.identifier(slot), jsx.fragment(children, depth)))
}

/** `{showIcon && <…/>}`: a layer a boolean prop shows. */
function whenShown(prop: string, drawn: es.SyntaxNode): es.SyntaxNode {
  return jsx.container(LOGICAL('&&', es.identifier(prop), drawn))
}

const MODULE = es.parseModule(dedent`
  import type { ComponentProps } from 'react'

  import styles from '$styles'

  export type $Props = $Type

  export function $Name($params: $Props) {
    return $body
  }
`)

const ICONIFY_IMPORT = es.parseModule(`import { Icon as ${ICONIFY} } from '@iconify/react'`).body
const SHEET_IMPORT = es.parseModule(`import '$sheet'`)
const MOTION_IMPORT = es.parseModule(
  `import { motion, type HTMLMotionProps } from 'motion/react'`
).body
const IMPORT_COMPONENT = es.parseModule(`import { $Component } from '$path'`)

/** For Tailwind, the stylesheet of the keyframes its utilities name, when a layer slides. */
function keyframeSheets(name: string, keyframes: readonly string[]) {
  return keyframes.length > 0 ? [{ path: `${name}.css`, content: `${keyframes.join('\n')}\n` }] : []
}

/**
 * A component as a React component on Radix UI: its parts as Radix primitives from the
 * `radix-ui` package, its variants' state styles in a CSS module, and props that extend the
 * Radix root's with its other variant properties.
 */
export const reactComponent: ComponentGenerator = async (drawn, options = {}) => {
  const component = radixPlacement(drawn)
  const styling = options.styling ?? 'css'
  const stylesPath = `${component.name}.module.css`
  const taken = declaredNames(component)
  const variants = await componentVariants(component, options, taken)
  const uses: MarkupUses = {
    lottie: reactLottie(component.tree, taken),
    component,
    classOf: classesOf(component, options, variants),
    kind: component.kind,
    choice: component.choice,
    components: new Set(),
    layers: new WeakMap(),
    icons: false,
    slotAlias: undefined,
    shaders: new Set(),
    motions: [],
    // The component, its props' type, what it imports, and the props it takes apart.
    taken
  }
  const body = element(component.tree, uses, 1)
  const imports = [
    ...(uses.motions.length > 0 ? MOTION_IMPORT : []),
    ...(uses.icons ? ICONIFY_IMPORT : []),
    ...(uses.shaders.size > 0 ? [shaderImport('shaders/react', uses.shaders)] : []),
    ...radixImport(component.kind),
    ...(uses.slotAlias ? radixNamespaceImport('Slot', uses.slotAlias) : []),
    ...[...uses.components].sort().flatMap(
      (name) =>
        es.fill(IMPORT_COMPONENT, {
          $Component: es.identifier(name),
          $path: es.string(`./${name}`)
        }).body
    )
  ]
  // Tailwind styles the markup itself, but for the keyframes its utilities name.
  const keyframes = styling === 'css' ? [] : collapseKeyframes(component.styles, 'radix')
  const sheetImport =
    keyframes.length > 0
      ? es.fill(SHEET_IMPORT, { $sheet: es.string(`./${component.name}.css`) }).body
      : []
  const [, stylesImport, ...rest] = es.fill(MODULE, {
    $styles: es.string(`./${stylesPath}`),
    $Props: es.identifier(`${component.name}Props`),
    $Type: propsType(component),
    $Name: es.identifier(component.name),
    $params: parameters(component),
    $body: body
  }).body
  const state =
    component.kind === 'numberField' && component.range ? NUMBER_STATE(component.range) : []
  const declared = variantsDeclarations(variants)
  prepend(rest.at(-1), [...state, ...declared.ui])
  const { lottie } = uses
  const react = reactImport({
    state: state.length > 0,
    // A single choice group's props come from Radix's own type, not `ComponentProps`.
    props: !SINGLE_PROPS[component.kind],
    slots: component.slots.length > 0
  })
  const program = {
    type: 'Program',
    sourceType: 'module',
    body: [
      ...react,
      ...imports,
      ...declared.imports,
      ...(styling === 'css' ? [stylesImport] : []),
      ...sheetImport,
      ...lottie.imports,
      ...declared.call,
      ...uses.motions,
      ...lottie.declarations,
      ...rest
    ]
  }
  // A CSS module is written beside the component, or for Tailwind the keyframes alone.
  const stylesheet =
    styling === 'css'
      ? [
          {
            path: stylesPath,
            content: compact([
              (await stateStylesToCSS(component.styles, 'radix')).css,
              shaderCSS(component.tree)
            ]).join('\n')
          }
        ]
      : keyframeSheets(component.name, keyframes)
  const model = component.model
  // A group's items are their own component, which the group's markup uses.
  const item = component.item ? await reactComponent(component.item, options) : null
  return {
    files: [
      ...(item?.files ?? []),
      {
        path: `${component.name}.tsx`,
        content: `${jsx.printModule(program)}\n`,
        // The template is filled with copies, so the body, which holds all the JSX, is read.
        layerIds: elementLayers(body, uses.layers)
      },
      ...stylesheet
    ],
    entry: { path: `./${component.name}`, named: true },
    ...valueArg(component.kind, model)
  }
}
