import { omit } from 'es-toolkit'
import * as v from 'valibot'

import { createDeferred, type Deferred } from '@open-pencil/std/async'
import { isDeadline, untilAborted, withDeadline } from '@open-pencil/std/timing'

import {
  HOST_CHANGED,
  HOST_ESCAPE,
  HOST_READY,
  HOST_REQUEST,
  HOST_SLOTS,
  HOST_WHEEL,
  hostFrameMessageSchema,
  requestDeadline,
  type ComponentFramework,
  type ComponentProp,
  type ComponentSnapshot,
  type HostAction,
  type HostSuccess,
  type HostWheel,
  type ProjectComponent,
  type SlotBox,
  type SlotPlace
} from './schema'

/** The width components lay out in until a caller gives one. */
const HOST_WIDTH = 1280

/** A component for a host to mount: its file's text, or the module the host imports it from. */
export interface ComponentSource {
  framework: ComponentFramework
  /** The file's name, which says how it compiles: `.vue`, `.tsx` or `.jsx`. */
  filename: string
  /** The file's text, for a host that compiles what it is sent. */
  source?: string
  /** The module as the host's server names it, for a host that runs a project's modules. */
  module?: string
  /** The name the module exports the component by; without it, its default export. */
  export?: string
}

export interface RenderedComponent {
  /** What it rendered, from a host that reads it: one that shows components live does not. */
  snapshot?: ComponentSnapshot
  /** The props the component declares, where its framework knows them at run time. */
  props: ComponentProp[]
  /** The slots the component's source declares, where it names them. */
  slots: string[]
}

/** A component its host failed to mount, with the props it declares, which it may have needed. */
export class ComponentRenderError extends Error {
  constructor(
    message: string,
    readonly props: ComponentProp[]
  ) {
    super(message)
    this.name = 'ComponentRenderError'
  }
}

/** A mounted component: render it again with other props, or take it down. */
export interface ComponentMount {
  readonly rendered: RenderedComponent
  update(props: Record<string, unknown>, slots?: readonly SlotBox[]): Promise<RenderedComponent>
  unmount(): Promise<void>
}

/** A frame that runs components apart from the editor. */
export interface ComponentHost {
  /** Mounts a component with its props and the layers that are its slot content. */
  mount(
    source: ComponentSource,
    props?: Record<string, unknown>,
    slots?: readonly SlotBox[]
  ): Promise<ComponentMount>
  /** The components the host offers: a project's, or none from one that compiles what it is sent. */
  list(): Promise<ProjectComponent[]>
  /** Removes the frame with everything mounted in it. */
  dispose(): void
}

/**
 * The page a host frame shows: a document of the editor's own making, which runs sandboxed with
 * an opaque origin, or one a project's server serves at an address.
 */
export type ComponentHostFrame = { srcdoc: string } | { url: string }

export interface ComponentHostOptions {
  frame: ComponentHostFrame
  /**
   * Called when what the frame's components render from changed, as a project's files do while
   * its dev server runs: what was rendered before may render otherwise now.
   */
  onChanged?: () => void
  /**
   * Called when the frame's page loaded again, as a project's does when its dev server bundles
   * a dependency anew: what was mounted in the page before is gone, and its mounts answer no
   * more, so a component shown there is mounted again. Requests not answered yet are asked of
   * the new page.
   */
  onReloaded?: () => void
  /** Called when Escape is pressed in a component shown live and the component left it alone. */
  onEscape?: () => void
  /**
   * Called with a wheel gesture over a component shown live that the component left alone, its
   * place in the editor's window, so the editor pans or zooms as over its canvas. The frame's
   * own page neither scrolls nor zooms with it.
   */
  onWheel?: (wheel: HostWheel) => void
  /**
   * Called when slot content of a component shown live moves, appears or is taken away, with
   * where each that is shown is now, by its `SlotBox.id`.
   */
  onSlots?: (places: SlotPlace[]) => void
  /** How wide the frame is while it is out of sight, in CSS pixels. */
  width?: number
  /**
   * The element the frame fills, where the component is shown and used live. Without one the
   * frame is out of sight and only reports what components render.
   */
  container?: HTMLElement
}

/**
 * Starts a component host: a frame that mounts the components it is asked to and reports what
 * they rendered. The editor never runs their code and never takes their markup into its own
 * document: a document of its own making runs sandboxed with an opaque origin, and a project's
 * page runs in its server's origin, apart from the editor's.
 */
export function createComponentHost(options: ComponentHostOptions): ComponentHost {
  const iframe = document.createElement('iframe')
  const { frame } = options
  // The origin the frame's messages come from, which nothing else may speak for.
  const origin = 'url' in frame ? new URL(frame.url).origin : 'null'
  if ('srcdoc' in frame) iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.style.cssText = options.container
    ? 'position:absolute;inset:0;width:100%;height:100%;border:0;display:block'
    : // Laid out, since a component may measure itself, and out of sight.
      `position:fixed;left:-100000px;top:0;width:${options.width ?? HOST_WIDTH}px;height:800px;border:0;visibility:hidden;pointer-events:none`
  if ('srcdoc' in frame) iframe.srcdoc = frame.srcdoc
  else iframe.src = frame.url

  const ready = createDeferred<undefined>()
  let loaded = false
  /** Counts the frame's pages: a mount belongs to the page it was made in. */
  let page = 0
  /** `wheel`, placed in the frame's viewport, placed in the editor's window. */
  const inEditor = (wheel: HostWheel): HostWheel => {
    const box = iframe.getBoundingClientRect()
    // The frame may be drawn scaled, as a canvas zoomed out draws it.
    const scaleX = iframe.offsetWidth > 0 ? box.width / iframe.offsetWidth : 1
    const scaleY = iframe.offsetHeight > 0 ? box.height / iframe.offsetHeight : 1
    return {
      ...wheel,
      clientX: box.left + wheel.clientX * scaleX,
      clientY: box.top + wheel.clientY * scaleY
    }
  }
  /** Requests not answered yet, each with what was asked, to ask again of a page that reloaded. */
  const pending = new Map<string, { answer: Deferred<HostSuccess>; request: HostAction }>()
  // A sandboxed document has no address to post to; a project's page is named by its own.
  const target = origin === 'null' ? '*' : origin
  const post = (id: string, request: HostAction) =>
    iframe.contentWindow?.postMessage({ type: HOST_REQUEST, id, request }, target)
  let requests = 0

  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.source !== iframe.contentWindow || event.origin !== origin) return
    const parsed = v.safeParse(hostFrameMessageSchema, event.data)
    if (!parsed.success) return
    const message = parsed.output
    if (message.type === HOST_CHANGED) {
      options.onChanged?.()
      return
    }
    if (message.type === HOST_ESCAPE) {
      options.onEscape?.()
      return
    }
    if (message.type === HOST_WHEEL) {
      options.onWheel?.(inEditor(omit(message, ['type'])))
      return
    }
    if (message.type === HOST_SLOTS) {
      options.onSlots?.(message.places)
      return
    }
    if (message.type === HOST_READY) {
      if (loaded) {
        // A page that loaded again holds none of what the last one mounted, and runs other
        // code than it did.
        page++
        options.onReloaded?.()
        options.onChanged?.()
      }
      loaded = true
      ready.resolve(undefined)
      // Ready a second time is a page that loaded again, as a dev server's does once it has
      // bundled the page's dependencies: what the last page was asked is asked of this one.
      for (const [id, { request }] of pending) post(id, request)
      return
    }
    const waiting = pending.get(message.id)
    if (!waiting) return
    pending.delete(message.id)
    if (message.ok) waiting.answer.resolve(message)
    else waiting.answer.reject(new ComponentRenderError(message.error, message.props ?? []))
  }
  window.addEventListener('message', onMessage)
  ;(options.container ?? document.body).append(iframe)

  // A request that expires is forgotten at once: never sent, nor asked again of a page that
  // reloads, so nothing it would mount outlives the caller that gave up on it.
  const send = (request: HostAction): Promise<HostSuccess> =>
    withDeadline(requestDeadline(request), async (signal) => {
      await untilAborted(ready.promise, signal)
      const id = `r${++requests}`
      const answer = createDeferred<HostSuccess>()
      pending.set(id, { answer, request })
      post(id, request)
      try {
        return await untilAborted(answer.promise, signal)
      } finally {
        pending.delete(id)
      }
    })

  // A frame in sight shows its components; one out of sight is there to say what they rendered.
  const reads = !options.container
  const rendered = (result: HostSuccess): RenderedComponent => {
    if (reads && !result.snapshot) throw new Error('The component host reported no render.')
    return { snapshot: result.snapshot, props: result.props ?? [], slots: result.slots ?? [] }
  }

  let mounts = 0
  return {
    async mount(source, props = {}, slots = []) {
      const mount = `m${++mounts}`
      let result: HostSuccess
      try {
        result = await send({ action: 'mount', mount, ...source, props, slots: [...slots], reads })
      } catch (error) {
        // A frame that answers late still mounts; taking it down follows the mount in turn.
        if (isDeadline(error)) void send({ action: 'unmount', mount }).catch(() => undefined)
        throw error
      }
      // The page that answered, which may be one that replaced the page first asked.
      const made = page
      const first = rendered(result)
      return {
        rendered: first,
        update: async (next, nextSlots = []) => {
          if (page !== made) throw new Error('The component host page loaded again.')
          return rendered(
            await send({ action: 'update', mount, props: next, slots: [...nextSlots], reads })
          )
        },
        unmount: async () => {
          if (page === made) await send({ action: 'unmount', mount })
        }
      }
    },
    list: async () => (await send({ action: 'list' })).components ?? [],
    dispose() {
      window.removeEventListener('message', onMessage)
      for (const { answer } of pending.values()) answer.reject(new Error('The host was disposed.'))
      pending.clear()
      iframe.remove()
    }
  }
}
