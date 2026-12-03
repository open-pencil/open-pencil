/** The controls a main component can behave as, in the order the picker lists them. */
export const BEHAVIOUR_KINDS = [
  'button',
  'textField',
  'textarea',
  'numberField',
  'toggle',
  'switch',
  'checkbox',
  'radio',
  'radioGroup',
  'toggleGroup',
  'slider',
  'progress',
  'tabs',
  'tab',
  'collapsible',
  'accordion',
  'popover',
  'tooltip',
  'hoverCard',
  'dropdownMenu',
  'select',
  'dialog'
] as const

export type BehaviourKind = (typeof BEHAVIOUR_KINDS)[number]

/**
 * The controls whose content opens over the design rather than in its flow: a trigger opens it,
 * after Reka's Popover, Tooltip, HoverCard, DropdownMenu, Select, and Dialog. A design draws the
 * content where it shows, beside the trigger or over the frame, in the component's Open variant.
 */
export const OVERLAY_KINDS: ReadonlySet<BehaviourKind> = new Set([
  'popover',
  'tooltip',
  'hoverCard',
  'dropdownMenu',
  'select',
  'dialog'
])

/** Whether a kind's content opens over the design, as `OVERLAY_KINDS` lists. */
export function isOverlayKind(kind: BehaviourKind): boolean {
  return OVERLAY_KINDS.has(kind)
}

/**
 * The interaction states a control can show, each drawn as a value of one variant property:
 * at rest, under the pointer, while pressed, focused from the keyboard, disabled, and invalid. Only
 * a form control has an invalid state (`hasInvalidState`), shown while its value fails validation.
 */
export const INTERACTION_STATES = [
  'rest',
  'hover',
  'pressed',
  'focus',
  'disabled',
  'invalid'
] as const

export type InteractionState = (typeof INTERACTION_STATES)[number]

/**
 * How a behaviour value is held. A boolean is a variant or boolean property of the component,
 * and text is a text property. Figma has no number property, so a number is the behaviour's
 * own (min, max, step, default); a choice is which item of a slot is active, the first by
 * default.
 */
export type BehaviourValueType = 'boolean' | 'text' | 'number' | 'choice'

/** A value of the control: its state, which preview reads and changes. */
export interface BehaviourValueContract {
  id: string
  type: BehaviourValueType
  /** Whether a boolean or text value must be bound before the behaviour is complete. */
  required: boolean
}

/**
 * A Reka UI subcomponent of the control, which is a slot of the component: the behaviour binds
 * it to one of the component's slot properties, never to a layer found by name.
 */
export interface BehaviourPartContract {
  id: string
  required: boolean
  /**
   * Whether the slot holds the control's items, each an instance with its own behaviour (a
   * radio, a toggle, a collapsible, a tab), which the control turns on and off. A tab list's
   * triggers may also be plain layers, which have no state of their own.
   */
  items?: boolean
  /**
   * The Reka UI part each child of the slot is, when the slot holds repeated parts: a tab list's
   * triggers, the tabs' content panels, or a group's items.
   */
  children?: string
  /**
   * An optional part worth binding, which authoring suggests without blocking: a dialog's
   * title, which names it to assistive technology.
   */
  recommended?: true
}

export interface BehaviourContract {
  values: BehaviourValueContract[]
  parts: BehaviourPartContract[]
}

const DISABLED: BehaviourValueContract = { id: 'disabled', type: 'boolean', required: false }

/** Whether a form control's value fails validation, which code marks with `aria-invalid`. */
const INVALID: BehaviourValueContract = { id: 'invalid', type: 'boolean', required: false }

/**
 * A text field or textarea: its text is a text property, and `filled`, when bound, draws the
 * empty field with its placeholder.
 */
const TEXT_INPUT: BehaviourContract = {
  values: [
    { id: 'value', type: 'text', required: true },
    { id: 'filled', type: 'boolean', required: false },
    DISABLED,
    INVALID
  ],
  parts: []
}

const OPEN: BehaviourValueContract = { id: 'open', type: 'boolean', required: false }

/**
 * An overlay: a trigger, and the content it opens, which `open` shows when bound to the
 * component's Open variant.
 */
const OVERLAY: BehaviourContract = {
  values: [OPEN, DISABLED],
  parts: [
    { id: 'trigger', required: true },
    { id: 'content', required: true }
  ]
}

/**
 * The behaviours OpenPencil knows, after Reka UI's primitives. Their states are drawn as the
 * component's variants and properties; their subcomponents (thumb, range, trigger, …) are the
 * component's slots, and the component itself is the control's root.
 */
export const BEHAVIOUR_CONTRACTS: Readonly<Record<BehaviourKind, BehaviourContract>> = {
  button: {
    values: [DISABLED],
    parts: []
  },
  textField: TEXT_INPUT,
  textarea: TEXT_INPUT,
  numberField: {
    values: [
      { id: 'value', type: 'number', required: false },
      { id: 'text', type: 'text', required: true },
      DISABLED,
      INVALID
    ],
    parts: [
      { id: 'increment', required: false },
      { id: 'decrement', required: false }
    ]
  },
  toggle: {
    values: [{ id: 'value', type: 'boolean', required: true }, DISABLED],
    parts: []
  },
  switch: {
    values: [{ id: 'value', type: 'boolean', required: true }, DISABLED, INVALID],
    parts: [{ id: 'thumb', required: false }]
  },
  checkbox: {
    values: [{ id: 'value', type: 'boolean', required: true }, DISABLED, INVALID],
    parts: [{ id: 'indicator', required: false }]
  },
  radio: {
    values: [{ id: 'value', type: 'boolean', required: true }, DISABLED, INVALID],
    parts: [{ id: 'indicator', required: false }]
  },
  radioGroup: {
    values: [DISABLED, INVALID],
    parts: [{ id: 'items', required: true, items: true, children: 'item' }]
  },
  toggleGroup: {
    values: [DISABLED],
    parts: [{ id: 'items', required: true, items: true, children: 'item' }]
  },
  slider: {
    values: [{ id: 'value', type: 'number', required: false }, DISABLED],
    parts: [
      { id: 'track', required: true },
      { id: 'range', required: false },
      { id: 'thumb', required: true }
    ]
  },
  tabs: {
    values: [{ id: 'value', type: 'choice', required: false }],
    parts: [
      { id: 'list', required: true, items: true, children: 'trigger' },
      { id: 'panels', required: false, children: 'content' }
    ]
  },
  // A tab list's trigger, after Reka's TabsTrigger: on while its tab is the chosen one.
  tab: {
    values: [
      { id: 'value', type: 'boolean', required: true },
      { id: 'disabled', type: 'boolean', required: false }
    ],
    parts: []
  },
  // Reka's and Radix's progress root is its track; a design may still draw one of its own.
  progress: {
    values: [{ id: 'value', type: 'number', required: false }],
    parts: [
      { id: 'track', required: false },
      { id: 'indicator', required: true }
    ]
  },
  // An accordion item's header is the heading its trigger is in; without one, the trigger is
  // put in a heading of its own.
  collapsible: {
    values: [{ id: 'open', type: 'boolean', required: false }, DISABLED],
    parts: [
      { id: 'header', required: false },
      { id: 'trigger', required: true },
      { id: 'content', required: true }
    ]
  },
  accordion: {
    values: [DISABLED],
    parts: [{ id: 'items', required: true, items: true, children: 'item' }]
  },
  popover: OVERLAY,
  // Opens while the pointer is over the trigger, or it has focus.
  tooltip: OVERLAY,
  hoverCard: OVERLAY,
  // An item chosen in its content closes it.
  // Each child of its content is an item, unless it is marked a label, separator, or group
  // (`LISTING_PARTS`), whose children are items again.
  dropdownMenu: {
    values: OVERLAY.values,
    parts: [
      { id: 'trigger', required: true },
      { id: 'content', required: true, children: 'item' }
    ]
  },
  // The item chosen in its content becomes its value, which the trigger shows as a text property.
  // As in Reka's anatomy, its items are the children of the viewport inside its content, or of
  // the content where it draws no viewport, which Reka and Radix leave optional.
  select: {
    values: [OPEN, { id: 'value', type: 'text', required: false }, DISABLED],
    parts: [
      { id: 'trigger', required: true },
      { id: 'content', required: true, children: 'item' },
      { id: 'viewport', required: false, children: 'item' }
    ]
  },
  // Its content opens over its frame, which a backdrop dims, and keeps focus until it closes. Its
  // title names it to assistive technology, and its description says more.
  dialog: {
    values: OVERLAY.values,
    parts: [
      ...OVERLAY.parts,
      { id: 'title', required: false, recommended: true },
      { id: 'description', required: false }
    ]
  }
}

export function behaviourContract(kind: BehaviourKind): BehaviourContract {
  return BEHAVIOUR_CONTRACTS[kind]
}

/**
 * The part whose children are the items a menu or a select lists, as the behaviour binds its
 * parts: the innermost bound one, so a select's viewport when bound, or else its content.
 */
export function listingPart(
  kind: BehaviourKind,
  bound: (partId: string) => boolean
): BehaviourPartContract | undefined {
  return BEHAVIOUR_CONTRACTS[kind].parts.findLast(
    (part) => part.children === 'item' && !part.items && bound(part.id)
  )
}

/**
 * What a child of a menu's or a select's listing can be other than an item, after Reka's and
 * Radix's `Group`, `Label`, and `Separator`. A listing can hold any number of each, so a layer
 * is marked with its own (`readListingPart`) rather than bound to a slot; a group's children are
 * items, labels, and separators again.
 */
export const LISTING_PARTS = ['group', 'label', 'separator'] as const

export type ListingPart = (typeof LISTING_PARTS)[number]

/** Whether a kind of control can be invalid: a form control, whose contract has `invalid`. */
export function hasInvalidState(kind: BehaviourKind): boolean {
  return BEHAVIOUR_CONTRACTS[kind].values.some((value) => value.id === 'invalid')
}

/** The interaction states a kind of control can show. */
export function interactionStatesOf(kind: BehaviourKind): InteractionState[] {
  return INTERACTION_STATES.filter((state) => state !== 'invalid' || hasInvalidState(kind))
}
