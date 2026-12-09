import { HEADING_RESET } from '#dom-css/behaviours/reset'
import { stateStylesToCSS } from '#dom-css/behaviours/states/css'
import { claimName } from '#dom-css/export/storybook/names'
import { isShadowCarrier, SHADOW_CARRIER_ATTRIBUTE } from '#dom-css/shadow-carrier'
import dedent from 'dedent'
import { compact, partition } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import { camelCase, kebabCase, upperFirst } from 'es-toolkit/string'

import { es, vue } from '@open-pencil/emit'
import type { ShaderComponent } from '@open-pencil/scene-graph/shaders'

import { progressWidth } from '../fields'
import { isAccordionHeader, needsOwnHeader } from '../groups'
import {
  drawsInput,
  FIELD_KINDS,
  type ComponentBinding,
  type ComponentElement,
  type ComponentGenerator,
  type ComponentModel,
  type ComponentNode,
  type GeneratedKind
} from '../model'
import { motionDeclaration } from '../motion'
import type { ComponentReference } from '../references'
import {
  drawnEffects,
  SHADER_CANVAS,
  shaderCSS,
  shaderEffectName,
  shaderImport,
  type ShaderLayer
} from '../shaders'
import { contentPlacement, inOverlayParts, itemText, overlayModels, selectValue } from './overlays'
import { REKA } from './reka'
import {
  classAttributes,
  componentVariants,
  uiDeclaration,
  variantsDeclaration,
  type ClassAttribute,
  type ComponentVariants
} from './tailwind-variants'

/**
 * Kinds whose two-way value is their input's, which binds it rather than the root. Their input
 * takes the caller's attributes too, such as `name` or `required`, and the root only `class`,
 * as the React components spread the caller's props on the input.
 */
const INPUT_MODEL: ReadonlySet<GeneratedKind> = new Set(['textField', 'textarea'])

/** Whether the caller's attributes go to the field's input: it is a field, and draws one. */
const attrsToInput = (component: ComponentModel) =>
  INPUT_MODEL.has(component.kind) && drawsInput(component.tree)

/**
 * Whether the caller's attributes go to the design's root by hand: to a field's input instead,
 * or to an overlay's root element, inside Reka's root, which renders none they would reach.
 */
const ownAttrs = (component: ComponentModel) => attrsToInput(component) || !!component.overlay

/** The caller's attributes, which an overlay's root element takes. */
const ALL_ATTRS = es.parseExpression('$attrs')

/** The caller's attributes but `class`, which the root takes, for a field's input. */
const INPUT_ATTRS = es.parseExpression('{ ...$attrs, class: undefined }')

/** The caller's `class`, which a field's root takes since its attributes go to the input. */
const ROOT_CLASS = es.parseExpression('$attrs.class')

/** The caller's attributes reach the input rather than falling through to the root. */
const NO_ATTRS_FALLTHROUGH = es.parseModule('defineOptions({ inheritAttrs: false })')

/** What a group's root fixes: one item chosen at a time, and an accordion that can all close. */
const ROOT_ATTRIBUTES: Partial<Record<GeneratedKind, vue.VueAttribute[]>> = {
  toggleGroup: [vue.attribute('type', 'single')],
  accordion: [vue.attribute('type', 'single'), vue.bound('collapsible', es.parseExpression('true'))]
}

const identifier = (name: string) => es.identifier(name)

const HEADING_STYLE = Object.entries(HEADING_RESET)
  .map(([property, value]) => `${property}: ${value}`)
  .join('; ')

/** `disabled || undefined`, so a native button sets `data-disabled` only while disabled. */
const DISABLED_FLAG = es.parseExpression('disabled || undefined')

/** `invalid || undefined`, so `aria-invalid` and `data-invalid` are set only while invalid. */
const INVALID_FLAG = es.parseExpression('invalid || undefined')

/** `aria-invalid` on the control a person fills in: a field's input, or else the root. */
const ariaInvalid = () => vue.bound('aria-invalid', INVALID_FLAG)

/**
 * A field's input keeps an `aria-invalid` the caller set while `invalid` is off, which the
 * binding after the caller's attributes would otherwise replace.
 */
const INPUT_ARIA_INVALID = es.parseExpression("invalid || $attrs['aria-invalid']")
const inputAriaInvalid = () => vue.bound('aria-invalid', INPUT_ARIA_INVALID)

function bindingAttributes(
  binding: ComponentBinding,
  uses: TemplateUses,
  native: boolean
): vue.VueAttribute[] {
  const { kind } = uses
  if (binding.type === 'model') {
    // An overlay's Reka root binds it, around the root element (`overlays.ts`).
    if (INPUT_MODEL.has(kind) || uses.component.overlay) return []
    // Reka's slider takes a list of values, which the model's single one stands in.
    const bound = uses.sliderValues ?? binding.name
    return [vue.model(identifier(bound), REKA[kind].model === 'open' ? 'open' : undefined)]
  }
  if (binding.type === 'prop') return [vue.bound(binding.attribute, identifier(binding.prop.name))]
  if (binding.type === 'value') return [vue.bound('value', identifier('value'))]
  if (binding.type === 'invalid')
    return [
      ...(FIELD_KINDS.has(kind) ? [] : [ariaInvalid()]),
      vue.bound('data-invalid', INVALID_FLAG)
    ]
  // Reka sets `data-disabled` on its own roots; a native root needs it for the state styles.
  return [
    ...(native && kind !== 'button' ? [] : [vue.bound('disabled', identifier('disabled'))]),
    ...(native ? [vue.bound('data-disabled', DISABLED_FLAG)] : [])
  ]
}

/** The number range a slider, progress bar, or number field's root is given. */
function rangeAttributes(component: ComponentModel): vue.VueAttribute[] {
  const { range } = component
  if (!range) return []
  const bound = (name: 'min' | 'max' | 'step') => vue.bound(name, es.number(range[name]))
  // A progress bar only takes its maximum; its minimum is where the indicator is empty.
  return component.kind === 'progress'
    ? [bound('max')]
    : [bound('min'), bound('max'), bound('step')]
}

function progressStyle(component: ComponentModel): vue.VueAttribute[] {
  const { range, model } = component
  const style = range && model ? progressWidth(range, identifier(model)) : null
  return style ? [vue.bound('style', style)] : []
}

/** `element`, recorded as drawing `layerId`, so code can link back to that layer. */
function drawing(
  element: vue.VueElement,
  layerId: string | undefined,
  uses: TemplateUses
): vue.VueElement {
  if (layerId) uses.layers.set(element, layerId)
  return element
}

/** A field's input: Reka's for a number field, else a native input or textarea. */
function inputNode(className: string, uses: TemplateUses): vue.VueElement {
  const { component } = uses
  if (component.kind === 'numberField') {
    uses.reka.add('NumberFieldInput')
    return vue.element('NumberFieldInput', [
      uses.classAttribute(className),
      ...(component.invalid ? [inputAriaInvalid()] : [])
    ])
  }
  const placeholder = component.text?.placeholder
  return vue.element(component.kind === 'textarea' ? 'textarea' : 'input', [
    uses.classAttribute(className),
    ...(component.model ? [vue.model(identifier(component.model))] : []),
    ...(placeholder ? [vue.attribute('placeholder', placeholder)] : []),
    // The caller's attributes, such as `name` or a placeholder of its own, after the design's.
    vue.spread(INPUT_ATTRS),
    ...(component.disabled ? [vue.bound('disabled', identifier('disabled'))] : []),
    ...(component.invalid ? [inputAriaInvalid()] : [])
  ])
}

/** What a template uses, which its script imports and declares. */
interface TemplateUses {
  component: ComponentModel
  kind: GeneratedKind
  /** The list a slider's root binds, standing in for its single value. */
  sliderValues: string | null
  /** Reka components. */
  reka: Set<string>
  /** Other generated components. */
  components: Set<string>
  icons: boolean
  /**
   * The `class` a layer's readable class name stands for, as the component is styled, after
   * the design's own classes on the layer.
   */
  classAttribute: ClassAttribute
  /** The `tv()` call the classes come from, styled with Tailwind Variants. */
  variants: ComponentVariants | null
  /** The layer each element draws, which code links back to. */
  layers: WeakMap<vue.VueElement, string>
  /** Effects of the `shaders` library its layers fill with. */
  shaders: Set<string>
  /** The motion each layer plays with the Motion library, declared in the script. */
  motions: es.SyntaxNode[]
  /** A ref per nested control drawn on, which its `v-model` binds. */
  models: { name: string }[]
  taken: Set<string>
}

/** The Iconify component, named apart from any component the design calls `Icon`. */
const ICONIFY = 'IconifyIcon'

function reference(node: ComponentReference, uses: TemplateUses): vue.VueElement {
  uses.components.add(node.component)
  const model = node.model
    ? claimName(`${camelCase(node.component)}${upperFirst(node.model)}`, uses.taken)
    : null
  if (model) uses.models.push({ name: model })
  return vue.element(
    node.component,
    [
      uses.classAttribute(node.className),
      ...node.props.map((prop) =>
        typeof prop.value === 'boolean'
          ? vue.bound(prop.name, es.parseExpression(String(prop.value)))
          : vue.attribute(prop.name, prop.value)
      ),
      // The control stays operable, starting from the value the design draws.
      ...(model && node.model ? [vue.model(identifier(model), node.model)] : [])
    ],
    // What it swaps in fills the component's slot for that property.
    (node.swaps ?? []).map((swap) =>
      vue.element(
        'template',
        [vue.slotTarget(swap.name)],
        swap.content.map((child) => templateNode(child, uses))
      )
    )
  )
}

/** A design element's attributes: what shows it, its part's own, the design's, and bindings. */
function elementAttributes(
  node: ComponentElement,
  uses: TemplateUses,
  { native, button }: { native: boolean; button: boolean }
): vue.VueAttribute[] {
  const root = node.part === 'root'
  return [
    ...(node.shownBy ? [vue.renderIf(identifier(node.shownBy))] : []),
    ...(button ? [vue.attribute('type', 'button')] : []),
    ...(root ? [...(ROOT_ATTRIBUTES[uses.kind] ?? []), ...rangeAttributes(uses.component)] : []),
    ...(uses.kind === 'progress' && node.part === 'indicator' ? progressStyle(uses.component) : []),
    // The heading around the trigger keeps its level but not its own margins.
    ...(isAccordionHeader(node, uses.kind) ? [vue.attribute('style', HEADING_STYLE)] : []),
    ...Object.entries(omit(node.attrs, ['class', SHADOW_CARRIER_ATTRIBUTE])).map(([name, value]) =>
      vue.attribute(name, value)
    ),
    ...classAttributesOf(node, uses),
    ...(root && uses.component.overlay ? [vue.spread(ALL_ATTRS)] : []),
    ...contentPlacement(node, uses.component),
    ...(node.value === undefined ? [] : [vue.attribute('value', node.value)]),
    ...(node.disabled ? [vue.bound('disabled', es.parseExpression('true'))] : []),
    ...node.bindings.flatMap((binding) => bindingAttributes(binding, uses, native))
  ]
}

/** A shader playing behind its layer's content, with telemetry off, as every export has it. */
function shaderCanvas(shader: ShaderLayer, uses: TemplateUses): vue.VueNode {
  const effect = (component: ShaderComponent): vue.VueNode => {
    uses.shaders.add(component.type)
    return vue.element(
      shaderEffectName(component.type),
      Object.entries(component.props ?? {}).map(([key, value]) =>
        typeof value === 'string'
          ? vue.attribute(kebabCase(key), value)
          : vue.bound(kebabCase(key), es.json(value))
      ),
      drawnEffects(component.children).map(effect)
    )
  }
  return vue.element(
    SHADER_CANVAS,
    [uses.classAttribute(shader.className), vue.bound('disable-telemetry', es.json(true))],
    drawnEffects(shader.preset.components).map(effect)
  )
}

/** The header Reka puts an accordion item's trigger in, which carries the heading level. */
function accordionHeader(children: vue.VueNode[], uses: TemplateUses) {
  uses.reka.add('AccordionHeader')
  return vue.element('AccordionHeader', [vue.attribute('style', HEADING_STYLE)], children)
}

function designElement(node: ComponentElement, uses: TemplateUses): vue.VueElement {
  const reka = node.part ? REKA[uses.kind].parts[node.part] : undefined
  if (reka) uses.reka.add(reka)
  const native = node.part === 'root' && !reka
  // A trigger frame that holds no button is one, so Enter and Space open its overlay.
  const button = (native && uses.kind === 'button') || !!node.focusable
  const [carriers, layers] = partition(node.children, isShadowCarrier)
  const drawnCarriers = carriers.map((child) => templateNode(child, uses))
  // Where the design draws no header around the trigger, one of Reka's goes around it.
  const content = layers.map((child) =>
    needsOwnHeader(child, uses.kind, uses.component.tree)
      ? accordionHeader([templateNode(child, uses)], uses)
      : templateNode(child, uses)
  )
  const shader = node.shader ? [shaderCanvas(node.shader, uses)] : []
  const tag = reka ?? (button ? 'button' : node.tag)
  // A layer with motion is a Motion element of its tag; one Reka draws keeps its part.
  const played =
    node.motion && !reka
      ? motionDeclaration(node.motion, node.className, `MotionProps<'${tag}'>`, uses.taken)
      : null
  if (played) uses.motions.push(played.declaration)
  const drawn = drawing(
    vue.element(
      played ? `motion.${tag}` : tag,
      [
        ...elementAttributes(node, uses, { native, button }),
        ...(played ? [vue.spread(identifier(played.name))] : [])
      ],
      // A slot frame shows what the caller passes, or the design's content.
      [
        ...shader,
        ...drawnCarriers,
        ...(node.slot
          ? [vue.element('slot', [vue.attribute('name', node.slot)], content)]
          : itemText(node, uses.component, content, uses.reka))
      ]
    ),
    node.layerId,
    uses
  )
  return inOverlayParts(node, uses.component, drawn, uses.reka)
}

function templateNode(node: ComponentNode, uses: TemplateUses): vue.VueNode {
  if (node.type === 'text') return vue.text(node.value)
  if (node.type === 'textProp') return vue.interpolation(identifier(node.name))
  if (node.type === 'reference')
    return inOverlayParts(
      node,
      uses.component,
      drawing(reference(node, uses), node.layerId, uses),
      uses.reka
    )
  if (node.type === 'input') {
    // A select's label shows its value, where a field's input takes it.
    const input = uses.component.overlay
      ? selectValue(uses.component, uses.classAttribute(node.className), uses.reka)
      : inputNode(node.className, uses)
    return drawing(input, node.layerId, uses)
  }
  if (node.type === 'icon') {
    uses.icons = true
    const icon = vue.element(ICONIFY, [
      vue.attribute('icon', node.icon),
      uses.classAttribute(node.className)
    ])
    return drawing(icon, node.layerId, uses)
  }
  if (!node.swap) return designElement(node, uses)
  // A swapped instance gives way to the caller's content; what shows it shows the slot.
  const { swap, shownBy, ...layer } = node
  const shown = shownBy ? [vue.renderIf(identifier(shownBy))] : []
  return vue.element('slot', [...shown, vue.attribute('name', swap)], [designElement(layer, uses)])
}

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

/** `defineProps`, with `withDefaults` when any prop has a default to give. */
/** Whether any prop has a default to give: a flag, a variant, a text, or a boolean. */
const hasDefaults = (component: ComponentModel) =>
  component.disabled ||
  component.invalid ||
  component.props.length > 0 ||
  component.texts.length > 0 ||
  component.booleans.length > 0

/** The props' declaration, kept as `name` when the script reads them. */
function propsDeclaration(component: ComponentModel, name: string | null): es.SyntaxNode[] {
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

const PROPS = es.parseModule('withDefaults(defineProps<$Props>(), $defaults)')
const REQUIRED_PROPS = es.parseModule('defineProps<$Props>()')
const NAMED_PROPS = es.parseModule('const $name = withDefaults(defineProps<$Props>(), $defaults)')
const MODEL = es.parseModule('const $model = defineModel<boolean>($name, { default: false })')
const CHOICE_MODEL = es.parseModule(
  'const $model = defineModel<$Type>($name, { default: $default })'
)
const OPEN_CHOICE_MODEL = es.parseModule('const $model = defineModel<$Type>($name)')
const VALUE_MODEL = es.parseModule(
  'const $model = defineModel<$Type>($name, { default: $default })'
)
const SLIDER_VALUES = es.parseModule(dedent`
  const $values = computed({
    get: () => [$model.value],
    set: (next: number[] | undefined) => {
      $model.value = next?.[0] ?? $model.value
    }
  })
`)

function namedImport(names: readonly string[], source: string, local = (name: string) => name) {
  return {
    type: 'ImportDeclaration',
    importKind: 'value',
    specifiers: names.map((name) => ({
      type: 'ImportSpecifier',
      imported: identifier(name),
      local: identifier(local(name))
    })),
    source: es.string(source)
  }
}

const IMPORT_COMPONENT = es.parseModule(`import $Component from '$path'`)
const MOTION_IMPORT = es.parseModule(`import { motion, type MotionProps } from 'motion-v'`).body
const MODEL_REF = es.parseModule('const $name = ref(true)')

/** What the script imports: Vue's helpers, Iconify, Reka, and other generated components. */
function scriptImports(uses: TemplateUses): es.SyntaxNode[] {
  const computes = !!uses.sliderValues || !!uses.variants?.props
  const helpers = compact([computes && 'computed', uses.models.length > 0 && 'ref'])
  return [
    ...(helpers.length > 0 ? [namedImport(helpers, 'vue')] : []),
    ...(uses.motions.length > 0 ? MOTION_IMPORT : []),
    ...(uses.icons ? [namedImport(['Icon'], '@iconify/vue', () => ICONIFY)] : []),
    ...(uses.reka.size > 0 ? [namedImport([...uses.reka].sort(), 'reka-ui')] : []),
    ...(uses.shaders.size > 0 ? [shaderImport('shaders/vue', uses.shaders)] : []),
    ...[...uses.components].sort().flatMap(
      (name) =>
        es.fill(IMPORT_COMPONENT, {
          $Component: identifier(name),
          $path: es.string(`./${name}.vue`)
        }).body
    )
  ]
}

/** The model's declaration: a choice, a number or text, or a boolean, and a slider's list. */
function modelDeclaration(component: ComponentModel, uses: TemplateUses): es.SyntaxNode[] {
  const name = component.model
  if (!name) return []
  const { choice, range, text } = component
  const base = { $model: identifier(name), $name: es.string(name) }
  if (choice)
    return es.fill(choice.default === null ? OPEN_CHOICE_MODEL : CHOICE_MODEL, {
      ...base,
      $Type: es.stringUnionType(choice.options),
      $default: choice.default === null ? es.OMIT : es.string(choice.default)
    }).body
  if (!range && !text) return es.fill(MODEL, base).body
  const model = es.fill(VALUE_MODEL, {
    ...base,
    $Type: es.parseType(range ? 'number' : 'string'),
    $default: range ? es.number(range.default) : es.string(text?.default ?? '')
  }).body
  const values = uses.sliderValues
    ? es.fill(SLIDER_VALUES, { $values: identifier(uses.sliderValues), $model: identifier(name) })
        .body
    : []
  return [...model, ...values]
}

/**
 * A design element's `class`: its own and its generated classes, and on a field's root the
 * caller's, since its other attributes go to the input. Vue joins a static `class` with a
 * bound one, and Tailwind Variants takes the caller's into its one binding.
 */
function classAttributesOf(node: ComponentElement, uses: TemplateUses): vue.VueAttribute[] {
  const caller = node.part === 'root' && attrsToInput(uses.component) ? ROOT_CLASS : undefined
  if (uses.variants) return [uses.classAttribute(node.className, node.attrs.class, caller)]
  return [
    uses.classAttribute(node.className, node.attrs.class),
    ...(caller ? [vue.bound('class', caller)] : [])
  ]
}

function script(component: ComponentModel, uses: TemplateUses): es.SyntaxNode {
  const { variants } = uses
  const props =
    component.valueProp || hasDefaults(component)
      ? propsDeclaration(component, variants?.props ?? null)
      : []
  const refs = uses.models.flatMap(
    (item) => es.fill(MODEL_REF, { $name: identifier(item.name) }).body
  )
  const options = ownAttrs(component) ? NO_ATTRS_FALLTHROUGH.body : []
  return {
    type: 'Program',
    sourceType: 'module',
    body: [
      ...scriptImports(uses),
      ...(variants ? variantsDeclaration(variants) : []),
      ...options,
      ...props,
      ...(variants ? uiDeclaration(variants) : []),
      ...modelDeclaration(component, uses),
      ...overlayModels(component),
      ...refs,
      ...uses.motions
    ]
  }
}

/**
 * A component as a Vue single-file component on Reka UI: its variants' state styles in a
 * scoped stylesheet, its parts as Reka components, and its props from the behaviour and its
 * other variant properties.
 */
export const vueComponent: ComponentGenerator = async (component, options = {}) => {
  const styling = options.styling ?? 'css'
  const taken = new Set([
    ...component.props.map((prop) => prop.name),
    ...component.texts.map((text) => text.name),
    ...component.booleans.map((prop) => prop.name),
    ...component.slots.map((slot) => slot.name),
    ...(component.model ? [component.model] : []),
    'disabled',
    'invalid'
  ])
  const variants = await componentVariants(component, options, taken)
  const uses: TemplateUses = {
    component,
    classAttribute: classAttributes(component, options, variants),
    variants,
    layers: new WeakMap(),
    kind: component.kind,
    sliderValues:
      component.kind === 'slider' && component.model ? claimName('values', taken) : null,
    reka: new Set(),
    components: new Set(),
    icons: false,
    shaders: new Set(),
    motions: [],
    models: [],
    // Refs share the script with the component's own props and model.
    taken
  }
  const template = templateNode(component.tree, uses)
  // Tailwind styles the markup itself; a stylesheet is written beside it otherwise.
  const style =
    styling === 'css'
      ? compact([(await stateStylesToCSS(component.styles)).css, shaderCSS(component.tree)]).join(
          '\n'
        )
      : undefined
  const path = `${component.name}.vue`
  // A group's items are their own component, which the group's template uses.
  const item = component.item ? await vueComponent(component.item, options) : null
  const sfc = { script: script(component, uses), template, style }
  return {
    files: [
      ...(item?.files ?? []),
      {
        path,
        content: vue.printComponent(sfc),
        layerIds: vue
          .componentElements(sfc)
          .map((element) => (element && uses.layers.get(element)) ?? null)
      }
    ],
    entry: { path: `./${path}`, named: false },
    // `v-model` binds the value, and its prop takes a story's initial value.
    valueArg: component.model
  }
}
