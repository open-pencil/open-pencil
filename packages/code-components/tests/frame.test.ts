import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { FrameworkAdapter, MountedComponent } from '#code-components/frame/adapter'
import {
  serveComponentHost,
  type LoadedComponent,
  type ServedComponentHost
} from '#code-components/frame/index'
import { reactAdapter } from '#code-components/frame/react'
import { vueAdapter } from '#code-components/frame/vue'
import { HOST_ESCAPE, HOST_REQUEST, type HostAction } from '#code-components/schema'
import { Window } from 'happy-dom'

import { createDeferred } from '@open-pencil/std/async'

/** The page a frame runs in: a happy-dom document, and the editor around it as `parent`. */
const posted: unknown[] = []
const editor = { postMessage: (message: unknown) => posted.push(message) }
const page = new EventTarget()
const PAGE_GLOBALS = {
  parent: editor,
  addEventListener: page.addEventListener.bind(page),
  removeEventListener: page.removeEventListener.bind(page)
}
const WINDOW_HEIGHT = 800
const saved = new Map<string, PropertyDescriptor | undefined>()
let dom: Window
let served: ServedComponentHost | undefined

beforeAll(() => {
  dom = new Window()
  Object.defineProperty(dom.document, 'fonts', { value: { ready: Promise.resolve() } })
  const globals: Record<string, unknown> = {
    ...PAGE_GLOBALS,
    document: dom.document,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    innerHeight: WINDOW_HEIGHT
  }
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  }
})

afterAll(async () => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
  await dom.happyDOM.close()
})

afterEach(() => {
  served?.stop()
  served = undefined
  posted.length = 0
})

/** A component that counts how often it is mounted and taken down. */
function counted() {
  const counts = { mounted: 0, unmounted: 0 }
  const component: MountedComponent = {
    props: [],
    update: () => Promise.resolve(),
    unmount: () => {
      counts.unmounted++
    }
  }
  return { counts, component }
}

/** A happy-dom element as the DOM's own types name it. */
function domElement(node: object): Element {
  if (!('tagName' in node)) throw new TypeError('The node is not an element.')
  return node as Element
}

function serve(
  mount: FrameworkAdapter['mount'],
  loaded: Omit<LoadedComponent, 'component'> = {}
): ServedComponentHost {
  const adapter: FrameworkAdapter = { mount, mounts: () => true, modules: {} }
  served = serveComponentHost({
    root: domElement(dom.document.body),
    adapters: { vue: adapter },
    accepts: () => true,
    load: () => ({ component: {}, ...loaded })
  })
  return served
}

function ask(id: string, request: HostAction): void {
  const event = Object.assign(new Event('message'), {
    data: { type: HOST_REQUEST, id, request },
    origin: 'null',
    source: editor
  })
  page.dispatchEvent(event)
}

const mountAction = (mount: string, reads = false): Extract<HostAction, { action: 'mount' }> => ({
  action: 'mount',
  mount,
  framework: 'vue',
  filename: 'Card.vue',
  props: {},
  reads
})

/** Lets the frame's pending work run: what it awaits settles before the next task. */
const settle = () => Bun.sleep(0)

describe('a component host frame', () => {
  test('a component that finishes mounting after the frame stopped is taken down', async () => {
    const { counts, component } = counted()
    const mounting = createDeferred<MountedComponent>()
    const host = serve(() => {
      counts.mounted++
      return mounting.promise
    })
    ask('r1', mountAction('m1'))
    await settle()
    host.stop()
    mounting.resolve(component)
    await settle()

    expect(counts).toEqual({ mounted: 1, unmounted: 1 })
    expect(dom.document.body.children).toHaveLength(0)
    expect(posted.filter((message) => JSON.stringify(message).includes('r1'))).toEqual([])
  })

  test('requests take turns: an unmount sent after a slow mount takes that mount down', async () => {
    const { counts, component } = counted()
    const mounting = createDeferred<MountedComponent>()
    serve(() => mounting.promise)
    ask('r1', mountAction('m1'))
    ask('r2', { action: 'unmount', mount: 'm1' })
    await settle()
    mounting.resolve(component)
    await settle()
    await settle()

    expect(counts.unmounted).toBe(1)
    expect(dom.document.body.children).toHaveLength(0)
  })

  test('Escape a live component left alone goes on to the editor, and one it used does not', async () => {
    serve(() => Promise.resolve(counted().component))
    ask('r1', mountAction('m1'))
    await settle()
    posted.length = 0

    const escape = () =>
      Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
    page.dispatchEvent(escape())
    const used = escape()
    used.preventDefault()
    page.dispatchEvent(used)

    expect(posted).toEqual([{ type: HOST_ESCAPE }])
  })
})

describe('what a frame knows of a component besides what its framework reads', () => {
  const size = { name: 'size', types: ['String'], required: false, options: ['sm', 'lg'] }

  test('it renders with a default for each prop a request leaves out, and says which props it takes', async () => {
    const rendered: unknown[] = []
    const { component } = counted()
    serve(
      (_component, _element, props) => {
        rendered.push(props)
        return Promise.resolve({
          ...component,
          update: (next) => {
            rendered.push(next)
            return Promise.resolve()
          }
        })
      },
      { props: [size], defaults: { size: 'sm', label: 'Save' } }
    )
    ask('r1', { ...mountAction('m1'), props: { label: 'Send' } })
    await settle()
    ask('r2', { action: 'update', mount: 'm1', props: {}, reads: false })
    await settle()

    expect(rendered).toEqual([
      { size: 'sm', label: 'Send' },
      { size: 'sm', label: 'Save' }
    ])
    expect(posted.at(-1)).toMatchObject({ id: 'r2', ok: true, props: [size] })
  })

  test('its setup is told which component it is, and whether it is shown live', async () => {
    const told: unknown[] = []
    const { component } = counted()
    serve((_component, _element, _props, _slots, _setup, _signal, context) => {
      told.push(context)
      return Promise.resolve(component)
    })
    ask('r1', { ...mountAction('m1'), module: '/src/Card.vue', export: 'Title' })
    await settle()
    ask('r2', mountAction('m2', true))
    await settle()

    expect(told).toEqual([
      { module: '/src/Card.vue', export: 'Title', live: true },
      { module: undefined, export: undefined, live: false }
    ])
  })
})

describe('the room a component is read in', () => {
  /** The style of the box a component whose element is styled `css` was read in. */
  async function readIn(css: string): Promise<string | null> {
    const { component } = counted()
    serve((_component, element) => {
      const root = document.createElement('div')
      root.style.cssText = css
      element.append(root)
      return Promise.resolve(component)
    })
    ask('r1', mountAction('m1', true))
    await settle()
    await settle()
    return dom.document.body.firstElementChild?.getAttribute('style') ?? null
  }

  test('one that fills what holds it gets the width of its content', async () => {
    expect(await readIn('width: 100%')).toContain('fit-content')
  })

  test('one as tall as the window is a page, and gets the width of one', async () => {
    expect(await readIn(`min-height: ${WINDOW_HEIGHT}px`)).toBeFalsy()
  })
})

test('a framework mounts its components, and not a route or a table of settings', () => {
  const Card = () => null
  expect([Card, { $$typeof: Symbol.for('react.memo') }].map(reactAdapter.mounts)).toEqual([
    true,
    true
  ])
  expect([{ path: '/' }, 'Card', undefined].map(reactAdapter.mounts)).toEqual([false, false, false])
  expect([{ setup: () => null }, 'Card', undefined].map(vueAdapter.mounts)).toEqual([
    true,
    false,
    false
  ])
})
