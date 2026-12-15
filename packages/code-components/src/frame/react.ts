import { groupBy, mapValues } from 'es-toolkit'
/** Mounts a component with React. */
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import { createRoot } from 'react-dom/client'
import * as ReactJSXRuntime from 'react/jsx-runtime'

import { CODE_SOURCE_ATTRIBUTE, codeSourceText } from '@open-pencil/scene-graph/code-components'
import { toError } from '@open-pencil/std/errors'

import type { SlotBox } from '../schema'
import {
  DEFAULT_SLOT,
  slotElement,
  type ComponentProps,
  type FrameworkAdapter,
  type MountedComponent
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

function mountNow(
  component: unknown,
  element: Element,
  props: ComponentProps,
  slots: readonly SlotBox[]
): MountedComponent {
  let failure: unknown
  const root = createRoot(element, {
    onUncaughtError: (error) => {
      failure = error
    }
  })
  const render = (nextProps: ComponentProps, nextSlots: readonly SlotBox[]) => {
    ReactDOM.flushSync(() =>
      root.render(
        React.createElement(
          component as React.ComponentType<ComponentProps>,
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

/** React as a host frame mounts components with it. */
export const reactAdapter: FrameworkAdapter = {
  mount: async (component, element, props, slots) => mountNow(component, element, props, slots),
  modules: {
    react: React,
    'react-dom': ReactDOM,
    'react/jsx-runtime': ReactJSXRuntime,
    'react/jsx-dev-runtime': ReactJSXDevRuntime
  }
}
