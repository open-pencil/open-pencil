import { groupBy, mapValues } from 'es-toolkit'
/** Mounts a compiled component with its framework, behind one contract for both. */
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { createRoot } from 'react-dom/client'
import * as ReactJSXRuntime from 'react/jsx-runtime'
import * as Vue from 'vue'

import { toError } from '@open-pencil/std/errors'
import { isRecord } from '@open-pencil/std/records'

import type { ComponentFramework, ComponentProp, SlotBox } from '@/app/code/components/host/schema'

type Props = Record<string, unknown>

export interface MountedComponent {
  /** The props the component declares, where its framework knows them at run time. */
  props: ComponentProp[]
  update(props: Props, slots: readonly SlotBox[]): Promise<void>
  unmount(): void
}

/** The slot content goes to when it names none: a Vue default slot, React's `children`. */
const DEFAULT_SLOT = 'default'

/** An element that stands in for a slot layer: a box of its size that keeps it in a flex row. */
function slotElement(box: SlotBox) {
  return {
    key: box.id,
    id: box.id,
    style: { width: `${box.width}px`, height: `${box.height}px`, flex: 'none' }
  }
}

/** What a component may import, by framework. */
export const FRAMEWORK_MODULES: Record<ComponentFramework, Record<string, unknown>> = {
  vue: { vue: Vue },
  react: {
    react: React,
    'react-dom': ReactDOM,
    'react/jsx-runtime': ReactJSXRuntime
  }
}

/** The name of a prop type's constructor, such as `String`. */
function constructorNames(type: unknown): string[] {
  const types = Array.isArray(type) ? type : [type]
  return types.flatMap((item: unknown) => (typeof item === 'function' ? [item.name] : []))
}

/** `value` as the plain data it holds, or nothing for a value a document cannot keep. */
function plainData(value: unknown): { default?: unknown } {
  if (value === undefined) return {}
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? { default: JSON.parse(text) as unknown } : {}
  } catch {
    return {}
  }
}

/**
 * A prop's default as plain data. Vue calls a function default of a prop that takes no function
 * to build the value, as an array's or an object's must be; one that reads the other props, or
 * throws without them, gives no default.
 */
function plainDefault(value: unknown, types: readonly string[]): { default?: unknown } {
  if (typeof value !== 'function') return plainData(value)
  if (types.includes('Function')) return {}
  try {
    return plainData((value as (props: Props) => unknown)({}))
  } catch {
    return {}
  }
}

/** A Vue component's runtime props: those `defineProps` or its `props` option declare. */
function vueProps(component: unknown): ComponentProp[] {
  const declared = isRecord(component) ? component.props : undefined
  if (Array.isArray(declared)) {
    return declared
      .filter((name): name is string => typeof name === 'string')
      .map((name) => ({ name, types: [], required: false }))
  }
  if (!isRecord(declared)) return []
  return Object.entries(declared).map(([name, option]) => {
    if (!isRecord(option)) return { name, types: constructorNames(option), required: false }
    const types = constructorNames(option.type)
    return {
      name,
      types,
      required: option.required === true,
      ...plainDefault(option.default, types)
    }
  })
}

/** Each slot's content as Vue takes it: a function that gives the slot's elements. */
function vueSlots(slots: readonly SlotBox[]): Record<string, () => Vue.VNode[]> {
  return mapValues(
    groupBy(slots, (box) => box.slot),
    (boxes) => () => boxes.map((box) => Vue.h('div', slotElement(box)))
  )
}

async function mountVue(
  component: unknown,
  element: Element,
  props: Props,
  slots: readonly SlotBox[]
): Promise<MountedComponent> {
  const current = Vue.shallowRef({ props, slots })
  let failure: unknown
  const app = Vue.createApp({
    render: () =>
      Vue.h(component as Vue.Component, current.value.props, vueSlots(current.value.slots))
  })
  app.config.errorHandler = (error) => {
    failure = error
  }
  const rendered = async () => {
    await Vue.nextTick()
    if (failure !== undefined) throw toError(failure)
  }
  app.mount(element)
  await rendered()
  return {
    props: vueProps(component),
    async update(nextProps, nextSlots) {
      current.value = { props: nextProps, slots: nextSlots }
      await rendered()
    },
    unmount: () => app.unmount()
  }
}

/**
 * A component's props with its slot content as React takes it: the default slot as `children`,
 * a named one as the prop of its name.
 */
function reactProps(props: Props, slots: readonly SlotBox[]): Props {
  const content = mapValues(
    groupBy(slots, (box) => box.slot),
    (boxes) => boxes.map((box) => React.createElement('div', slotElement(box)))
  )
  const { [DEFAULT_SLOT]: children, ...named } = content
  return Object.hasOwn(content, DEFAULT_SLOT)
    ? { ...props, ...named, children }
    : { ...props, ...named }
}

function mountReact(
  component: unknown,
  element: Element,
  props: Props,
  slots: readonly SlotBox[]
): MountedComponent {
  let failure: unknown
  const root = createRoot(element, {
    onUncaughtError: (error) => {
      failure = error
    }
  })
  const render = (nextProps: Props, nextSlots: readonly SlotBox[]) => {
    ReactDOM.flushSync(() =>
      root.render(
        React.createElement(
          component as React.ComponentType<Props>,
          reactProps(nextProps, nextSlots)
        )
      )
    )
    if (failure !== undefined) throw toError(failure)
  }
  render(props, slots)
  return {
    props: [],
    update: (nextProps, nextSlots) => Promise.resolve(render(nextProps, nextSlots)),
    unmount: () => root.unmount()
  }
}

/** Mounts `component` in `element` with its slot content and waits until it has rendered. */
export async function mountComponent(
  framework: ComponentFramework,
  component: unknown,
  element: Element,
  props: Props,
  slots: readonly SlotBox[]
): Promise<MountedComponent> {
  if (framework === 'vue') return mountVue(component, element, props, slots)
  return mountReact(component, element, props, slots)
}
