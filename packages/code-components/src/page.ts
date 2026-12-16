import * as v from 'valibot'

import { createDeferred, type Deferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import {
  HOST_CHANGED,
  HOST_READY,
  HOST_REQUEST,
  hostFrameMessageSchema,
  type ComponentFramework,
  type ComponentProp,
  type ComponentSnapshot,
  type HostAction,
  type HostSuccess,
  type ProjectComponent,
  type SlotBox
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
    if (message.type === HOST_READY) {
      // A page that loaded again runs other code than the one before it.
      if (loaded) options.onChanged?.()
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

  const send = (request: HostAction): Promise<HostSuccess> =>
    withDeadline(DEADLINE_MS.request, async () => {
      await ready.promise
      const id = `r${++requests}`
      const answer = createDeferred<HostSuccess>()
      pending.set(id, { answer, request })
      post(id, request)
      try {
        return await answer.promise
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
      const first = rendered(
        await send({ action: 'mount', mount, ...source, props, slots: [...slots], reads })
      )
      return {
        rendered: first,
        update: async (next, nextSlots = []) =>
          rendered(
            await send({ action: 'update', mount, props: next, slots: [...nextSlots], reads })
          ),
        unmount: async () => {
          await send({ action: 'unmount', mount })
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
