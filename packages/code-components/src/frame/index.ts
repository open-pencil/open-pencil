/**
 * A component host frame's side of the protocol: mounts the components the editor asks for with
 * their framework and answers with what they rendered. How a component is found is the frame's
 * own: one compiles the source it is sent, another imports a module of the project it runs in.
 */
import { matchesKeyboardEvent, type HotkeyChord } from '@tanstack/hotkeys'
import * as v from 'valibot'

import type { CodeComponentFramework } from '@open-pencil/scene-graph/code-components'
import { createMutex } from '@open-pencil/std/async'
import { errorMessage } from '@open-pencil/std/errors'
import { isDeadline, SECOND_MS, sleep, withDeadline } from '@open-pencil/std/timing'

import { ComponentRenderError } from '../error'
import {
  HOST_CHANGED,
  HOST_ESCAPE,
  HOST_READY,
  HOST_RESULT,
  HOST_SLOTS,
  HOST_WHEEL,
  hostRequestSchema,
  requestDeadline,
  type HostFrameMessage,
  type HostResult,
  type HostSuccess,
  type MountAction,
  type ProjectComponent
} from '../schema'
import {
  declaredProps,
  type ComponentProps,
  type FrameworkAdapter,
  type KnownProp,
  type MountedComponent
} from './adapter'
import { watchSlots } from './slots'
import { snapshot } from './snapshot'

export type {
  ComponentProps,
  FrameworkAdapter,
  MountedComponent,
  MountOptions,
  SetupContext
} from './adapter'

/** A component found for a mount request, ready for its framework. */
export interface LoadedComponent {
  /** The component itself, as its framework mounts it. */
  component: unknown
  /** Styles to add to the page while it is mounted, for a frame that compiled them. */
  css?: string
  /** The slots its source declares, where the frame read its source. */
  slots?: string[]
  /**
   * The props the frame knows it takes besides what its framework reads from it: those its
   * types name, or its project lists.
   */
  props?: KnownProp[]
  /** What it renders with for each prop a request leaves out, where its project says. */
  defaults?: ComponentProps
}

export interface ComponentFrameOptions {
  /** The element components mount in. */
  root: Element
  /** The frameworks this frame mounts with; a request for another is refused. */
  adapters: Partial<Record<CodeComponentFramework, FrameworkAdapter>>
  /** Finds the component a request names: compiles its source, or imports its module. */
  load(request: MountAction, adapter: FrameworkAdapter): Promise<LoadedComponent> | LoadedComponent
  /**
   * Whether a page at `origin` may ask this frame to mount components and read what they
   * rendered. A frame any page can load, such as one a dev server serves, names its editors;
   * a sandboxed frame only its creator holds takes every request.
   */
  accepts(origin: string): boolean
  /** What each framework's components mount with around them, as its adapter takes it. */
  setup?: Partial<Record<CodeComponentFramework, unknown>>
  /** The components the frame offers to be mounted, for one that runs a project's modules. */
  components?(): ProjectComponent[] | Promise<ProjectComponent[]>
}

interface Mount {
  element: HTMLElement
  style: HTMLStyleElement
  component: MountedComponent
  /** The slots its source declares. */
  slots: string[]
  /** The elements that stand in for its slot content, by `id`, while it is shown live. */
  followed: string[]
  /** The props the frame knows it takes besides what its framework reads. */
  props: readonly KnownProp[]
  defaults: ComponentProps
}

type Answer = Pick<HostSuccess, 'snapshot' | 'props' | 'slots' | 'components'>

/** A frame that answers its editor. */
export interface ServedComponentHost {
  /** Tells the editor that what the frame's components render from changed. */
  changed(): void
  /** Stops answering and takes down what is mounted. */
  stop(): void
}

/**
 * How long a render's pictures and fonts are waited for before it is read as it stands: one that
 * never loads leaves the read time to answer within the request.
 */
const SETTLE_MS = 3 * SECOND_MS

/**
 * How a component is laid out to be read: at the width its content takes, up to the page's. One
 * that fills what holds it, as a card does, would otherwise be as wide as the page whatever it
 * holds, and one with nothing in it yet still gets room to be seen and filled.
 */
const READ_STYLE = 'width:fit-content;min-width:min(320px,100%);max-width:100%'

/**
 * Whether what `element` holds is a page: something in it is styled as tall as the window, with
 * `100vh` or a height that fills one, and so is laid out for the window's width too.
 */
function holdsPage(element: Element): boolean {
  const tall = `${innerHeight}px`
  return Array.from(element.querySelectorAll('*')).some((each) => {
    const { height, minHeight } = getComputedStyle(each)
    return height === tall || minHeight === tall
  })
}

/** Lays `element` out to be read: a page as wide as the window, anything else as its content. */
function sizeToRead(element: HTMLElement): void {
  element.style.cssText = READ_STYLE
  if (holdsPage(element)) element.style.cssText = ''
}

/** How long a request past its deadline is given to let go of the page before the next enters. */
const WIND_DOWN_MS = SECOND_MS

/** The key that leaves a component shown live, when the component does nothing with it. */
const LEAVE_SHORTCUT: HotkeyChord = 'Escape'

/** Settles once `image` has loaded or failed to. */
function loaded(image: HTMLImageElement): Promise<void> {
  if (image.complete) return Promise.resolve()
  return new Promise((resolve) => {
    image.addEventListener('load', () => resolve(), { once: true })
    image.addEventListener('error', () => resolve(), { once: true })
  })
}

/**
 * Pictures and fonts the render asked for, so the snapshot is of the component as it settles.
 * A picture is waited for until it has loaded, not until it is decoded: a browser decodes for a
 * frame it is about to paint, and paints none for a frame out of sight.
 */
async function settled(element: Element, signal: AbortSignal): Promise<void> {
  const settling = Promise.all([
    document.fonts.ready,
    ...Array.from(element.querySelectorAll('img'), loaded)
  ])
  try {
    await withDeadline(SETTLE_MS, () => settling, signal)
  } catch (error) {
    signal.throwIfAborted()
    if (!isDeadline(error)) throw error
  }
}

/**
 * Answers the editor's requests from this frame until `stop` is called, and tells the page
 * around it that it is ready.
 */
export function serveComponentHost(options: ComponentFrameOptions): ServedComponentHost {
  const mounts = new Map<string, Mount>()
  /** Where the editor that last asked is, which is told of changes; none has asked at first. */
  let editor: string | undefined
  let stopped = false
  /**
   * Requests take turns, each to its answer: mounts share the page and its stylesheets, so one
   * mounting while another is read could restyle it.
   */
  const turns = createMutex()

  function drop(id: string): void {
    const mount = mounts.get(id)
    if (!mount) return
    mounts.delete(id)
    mount.component.unmount()
    mount.element.remove()
    mount.style.remove()
  }

  /** Throws once the request `signal` belongs to expired, or the frame stopped. */
  function current(signal: AbortSignal): void {
    signal.throwIfAborted()
    if (stopped) throw new Error('The component host stopped.')
  }

  /** Counts the reads of a render, so only the newest gives the styles back. */
  let readCount = 0

  /**
   * What `mount` rendered. It is read with the other mounts' compiled styles switched off, so
   * one component's rules never style another's read.
   */
  async function answer(mount: Mount, reads: boolean, signal: AbortSignal): Promise<Answer> {
    if (reads) sizeToRead(mount.element)
    await settled(mount.element, signal)
    current(signal)
    const declared = {
      props: declaredProps(mount.component.props, mount.props),
      slots: mount.slots
    }
    if (!reads) return declared
    // The newest read owns which styles apply. One still running past its deadline, when the
    // next request has entered, finds this read's styles set and leaves them as they are.
    const read = ++readCount
    for (const each of mounts.values()) each.style.disabled = each !== mount
    try {
      return { ...declared, snapshot: await snapshot(mount.element) }
    } finally {
      if (read === readCount) for (const each of mounts.values()) each.style.disabled = false
    }
  }

  async function mountComponent(action: MountAction, signal: AbortSignal): Promise<Answer> {
    drop(action.mount)
    const adapter = options.adapters[action.framework]
    if (!adapter) throw new Error(`This host mounts no ${action.framework} components.`)
    const loaded = await options.load(action, adapter)
    current(signal)
    if (loaded.component === undefined) {
      throw new Error(
        action.export === undefined
          ? 'The file has no default export to mount.'
          : `The file exports no ${action.export} to mount.`
      )
    }
    const style = document.createElement('style')
    style.textContent = loaded.css ?? ''
    document.head.append(style)
    const element = document.createElement('div')
    // One shown live fills the box its layer has on the canvas.
    if (action.reads) element.style.cssText = READ_STYLE
    options.root.append(element)
    let component: MountedComponent | undefined
    try {
      component = await adapter.mount(loaded.component, {
        element,
        props: { ...loaded.defaults, ...action.props },
        slots: action.slots,
        setup: options.setup?.[action.framework],
        context: { module: action.module, export: action.export, live: !action.reads },
        signal
      })
      current(signal)
      const mount = {
        element,
        style,
        component,
        slots: loaded.slots ?? [],
        followed: action.reads ? [] : action.slots.map((box) => box.id),
        props: loaded.props ?? [],
        defaults: loaded.defaults ?? {}
      }
      mounts.set(action.mount, mount)
      slots.follow()
      const answered = await answer(mount, action.reads, signal)
      current(signal)
      return answered
    } catch (error) {
      // The editor gets no mount to take down from a failed one, so nothing of it stays.
      if (mounts.get(action.mount)?.element === element) drop(action.mount)
      else {
        component?.unmount()
        element.remove()
        style.remove()
      }
      // Its props go with the failure: one it requires and was not given may be why.
      throw new ComponentRenderError(
        errorMessage(error),
        declaredProps(adapter.declares?.(loaded.component) ?? [], loaded.props ?? [])
      )
    }
  }

  async function run(
    action: v.InferOutput<typeof hostRequestSchema>['request'],
    signal: AbortSignal
  ): Promise<Answer> {
    if (action.action === 'unmount') {
      drop(action.mount)
      return {}
    }
    if (action.action === 'list') return { components: (await options.components?.()) ?? [] }
    current(signal)
    if (action.action === 'mount') return mountComponent(action, signal)
    const mount = mounts.get(action.mount)
    if (!mount) throw new Error('The component is not mounted.')
    await mount.component.update({ ...mount.defaults, ...action.props }, action.slots, signal)
    if (!action.reads) mount.followed = action.slots.map((box) => box.id)
    slots.follow()
    return answer(mount, action.reads, signal)
  }

  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.source !== parent || !options.accepts(event.origin)) return
    const message = v.safeParse(hostRequestSchema, event.data)
    if (!message.success) return
    const { id, request } = message.output
    // An opaque origin, as a sandboxed page's, has no address to post to.
    const target = event.origin === 'null' ? '*' : event.origin
    editor = target
    // A request still running when the frame stopped goes unanswered, as one that came after.
    const report = (result: HostResult) => {
      if (!stopped) parent.postMessage(result, target)
    }
    void turns
      .run(async () => {
        let work: Promise<unknown> = Promise.resolve()
        try {
          return await withDeadline(requestDeadline(request), (signal) => {
            const answered = run(request, signal)
            work = answered
            return answered
          })
        } finally {
          // A request past its deadline still holds the page, as a read with other mounts'
          // styles off does: the next one waits until it has let go. Work that never ends, as
          // a module that never loads, is waited for only so long, so the host answers again.
          await Promise.race([work.catch(() => undefined), sleep(WIND_DOWN_MS)])
        }
      })
      .then(
        (result) => report({ type: HOST_RESULT, id, ok: true, ...result }),
        (error: unknown) =>
          report({
            type: HOST_RESULT,
            id,
            ok: false,
            error: errorMessage(error),
            props: error instanceof ComponentRenderError ? error.props : undefined
          })
      )
  }
  /** Tells the editor that last asked, which is the one that shows the frame's components. */
  const tell = (message: HostFrameMessage) => {
    if (editor !== undefined && !stopped) parent.postMessage(message, editor)
  }
  const slots = watchSlots(
    () => Array.from(mounts.values()).flatMap((mount) => mount.followed),
    (places) => tell({ type: HOST_SLOTS, places })
  )
  // Keys and the wheel go to the focused frame and the one under the pointer, never to the
  // editor around it: what a component shown live leaves alone goes on to the editor, which
  // leaves editing on Escape and pans or zooms on the wheel.
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && matchesKeyboardEvent(event, LEAVE_SHORTCUT)) {
      tell({ type: HOST_ESCAPE })
    }
  }
  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented || editor === undefined) return
    // The page would scroll or zoom under the editor's pan and zoom.
    event.preventDefault()
    tell({
      type: HOST_WHEEL,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      clientX: event.clientX,
      clientY: event.clientY,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey
    })
  }
  addEventListener('message', onMessage)
  addEventListener('keydown', onKeyDown)
  addEventListener('wheel', onWheel, { passive: false })
  // Says nothing but that the frame listens, so it goes to whatever page holds the frame.
  parent.postMessage({ type: HOST_READY }, '*')
  return {
    changed() {
      tell({ type: HOST_CHANGED })
    },
    stop() {
      stopped = true
      slots.stop()
      removeEventListener('message', onMessage)
      removeEventListener('keydown', onKeyDown)
      removeEventListener('wheel', onWheel)
      for (const id of Array.from(mounts.keys())) drop(id)
    }
  }
}
