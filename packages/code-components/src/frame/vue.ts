import { groupBy, mapValues } from 'es-toolkit'
/** Mounts a component with Vue, and reads the props it declares at run time. */
import * as Vue from 'vue'
import * as VueJSXRuntime from 'vue/jsx-runtime'

import { createDeferred } from '@open-pencil/std/async'
import { toError } from '@open-pencil/std/errors'
import { isRecord } from '@open-pencil/std/records'
import { untilAborted } from '@open-pencil/std/timing'

import type { ComponentProp, SlotBox } from '../schema'
import {
  slotElement,
  type ComponentProps,
  type FrameworkAdapter,
  type MountedComponent,
  type SetupContext
} from './adapter'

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
    return plainData((value as (props: ComponentProps) => unknown)({}))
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

/**
 * What a project gives every Vue component the host mounts: it is called with the app each
 * component mounts in before it mounts, and what the host knows of the component, to install the
 * plugins the project's own app does.
 */
export type VueSetup = (app: Vue.App, context: SetupContext) => void | Promise<void>

async function mount(
  component: unknown,
  element: Element,
  props: ComponentProps,
  slots: readonly SlotBox[],
  setup?: unknown,
  signal?: AbortSignal,
  context: SetupContext = { live: false }
): Promise<MountedComponent> {
  const current = Vue.shallowRef({ props, slots })
  let failure: unknown
  /** Settles once the component's setup has, which one that awaits in it takes a while to. */
  let resolved = createDeferred<undefined>()
  const app = Vue.createApp({
    render: () =>
      // A component whose setup awaits renders only under a boundary that waits for it.
      Vue.h(
        Vue.Suspense,
        {
          onPending: () => {
            resolved = createDeferred()
          },
          onResolve: () => resolved.resolve(undefined)
        },
        {
          default: () =>
            Vue.h(component as Vue.Component, current.value.props, vueSlots(current.value.slots))
        }
      )
  })
  app.config.errorHandler = (error) => {
    failure = error
    resolved.resolve(undefined)
  }
  /** Settles once the component rendered, or rejects once `until` aborts before it has. */
  const rendered = async (until: AbortSignal | undefined) => {
    await Vue.nextTick()
    if (failure === undefined) {
      await (until ? untilAborted(resolved.promise, until) : resolved.promise)
    }
    await Vue.nextTick()
    if (failure !== undefined) throw toError(failure)
  }
  if (typeof setup === 'function') await (setup as VueSetup)(app, context)
  signal?.throwIfAborted()
  app.mount(element)
  try {
    await rendered(signal)
  } catch (error) {
    // What the component set up as it mounted is released as its unmount hooks release it.
    app.unmount()
    throw error
  }
  return {
    props: vueProps(component),
    async update(nextProps, nextSlots, until) {
      current.value = { props: nextProps, slots: nextSlots }
      await rendered(until)
    },
    unmount: () => app.unmount()
  }
}

/** Vue as a host frame mounts components with it. */
export const vueAdapter: FrameworkAdapter = {
  mount,
  // Vue renders a component's options, or a function; a string is an element's name.
  mounts: (value) => typeof value === 'function' || isRecord(value),
  declares: vueProps,
  // A file whose script writes JSX calls Vue's runtime for it.
  modules: { vue: Vue, 'vue/jsx-runtime': VueJSXRuntime }
}
