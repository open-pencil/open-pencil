import { groupBy, mapValues } from 'es-toolkit'
/** Mounts a component with React. */
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { createRoot } from 'react-dom/client'
import * as ReactJSXRuntime from 'react/jsx-runtime'

import { CODE_SOURCE_ATTRIBUTE, codeSourceText } from '@open-pencil/scene-graph/code-components'
import { toError } from '@open-pencil/std/errors'
import { isRecord } from '@open-pencil/std/records'

import type { SlotBox } from '../schema'
import {
  DEFAULT_SLOT,
  slotElement,
  type ComponentProps,
  type FrameworkAdapter,
  type MountedComponent,
  type SetupContext
} from './adapter'

/** Where the development JSX transform says an element is written. */
interface JSXSource {
  lineNumber?: number
  columnNumber?: number
}

/**
 * React's development JSX runtime as a compiled file calls it, on the production one: a native
 * element takes where the file writes it as the attribute a rendered layer keeps. A component
 * takes none, since only it knows which element its props reach.
 */
const ReactJSXDevRuntime = {
  Fragment: ReactJSXRuntime.Fragment,
  jsxDEV(
    type: React.ElementType,
    props: ComponentProps,
    key: React.Key | undefined,
    isStatic: boolean,
    source?: JSXSource
  ): React.ReactElement {
    const create = isStatic ? ReactJSXRuntime.jsxs : ReactJSXRuntime.jsx
    if (typeof type !== 'string' || source?.lineNumber === undefined) {
      return create(type, props, key)
    }
    const position = { line: source.lineNumber, column: source.columnNumber ?? 1 }
    return create(type, { ...props, [CODE_SOURCE_ATTRIBUTE]: codeSourceText(position) }, key)
  }
}

/**
 * A component's props with its slot content as React takes it: the default slot as `children`,
 * a named one as the prop of its name.
 */
function reactProps(props: ComponentProps, slots: readonly SlotBox[]): ComponentProps {
  const content = mapValues(
    groupBy(slots, (box) => box.slot),
    (boxes) => boxes.map((box) => React.createElement('div', slotElement(box)))
  )
  const { [DEFAULT_SLOT]: children, ...named } = content
  return Object.hasOwn(content, DEFAULT_SLOT)
    ? { ...props, ...named, children }
    : { ...props, ...named }
}

/**
 * What a project gives every React component the host mounts: it is called with the component's
 * element and what the host knows of the component, and returns what renders in its place, such
 * as the element under the providers the project's own app renders under.
 */
export type ReactSetup = (component: React.ReactElement, context: SetupContext) => React.ReactNode

/** What a setup is told of a component a frame mounts from source it was sent. */
const NO_CONTEXT: SetupContext = { live: false }

function mountNow(
  component: unknown,
  element: Element,
  props: ComponentProps,
  slots: readonly SlotBox[],
  setup?: unknown,
  context: SetupContext = NO_CONTEXT
): MountedComponent {
  const around = typeof setup === 'function' ? (setup as ReactSetup) : undefined
  let failure: unknown
  const root = createRoot(element, {
    onUncaughtError: (error) => {
      failure = error
    }
  })
  const render = (nextProps: ComponentProps, nextSlots: readonly SlotBox[]) => {
    const rendered = React.createElement(
      component as React.ComponentType<ComponentProps>,
      reactProps(nextProps, nextSlots)
    )
    ReactDOM.flushSync(() => root.render(around ? around(rendered, context) : rendered))
    if (failure !== undefined) throw toError(failure)
  }
  try {
    render(props, slots)
  } catch (error) {
    root.unmount()
    throw error
  }
  return {
    props: [],
    update: async (nextProps, nextSlots, signal) => {
      signal?.throwIfAborted()
      render(nextProps, nextSlots)
    },
    unmount: () => root.unmount()
  }
}

/**
 * Whether React renders `value` as a component: a function or class, or an object it marks, such
 * as a memo's. A string would render as an element of that name.
 */
const isComponent = (value: unknown): boolean =>
  typeof value === 'function' || (isRecord(value) && '$$typeof' in value)

/** React as a host frame mounts components with it. */
export const reactAdapter: FrameworkAdapter = {
  mounts: isComponent,
  mount: async (component, element, props, slots, setup, signal, context) => {
    signal?.throwIfAborted()
    if (!isComponent(component)) throw new Error('The export is not a React component.')
    return mountNow(component, element, props, slots, setup, context)
  },
  modules: {
    react: React,
    'react-dom': ReactDOM,
    'react/jsx-runtime': ReactJSXRuntime,
    'react/jsx-dev-runtime': ReactJSXDevRuntime
  }
}
