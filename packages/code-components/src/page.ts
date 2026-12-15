import * as v from 'valibot'

import { createDeferred, type Deferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { hostDocument } from '@/app/code/components/host/document'
import frameScript from '@/app/code/components/host/frame/index.ts?script-file'
import {
  HOST_READY,
  HOST_REQUEST,
  hostFrameMessageSchema,
  type ComponentFramework,
  type ComponentProp,
  type ComponentSnapshot,
  type HostAction,
  type HostSuccess,
  type SlotBox
} from '@/app/code/components/host/schema'

/** The width components lay out in until a caller gives one. */
const HOST_WIDTH = 1280

export interface ComponentSource {
  framework: ComponentFramework
  /** The file's name, which says how it compiles: `.vue`, `.tsx` or `.jsx`. */
  filename: string
  source: string
}

export interface RenderedComponent {
  /** What it rendered, from a host that reads it: one that shows components live does not. */
  snapshot?: ComponentSnapshot
  /** The props the component declares, where its framework knows them at run time. */
  props: ComponentProp[]
  /** The slots the component's source declares, where it names them. */
  slots: string[]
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
  /** Removes the frame with everything mounted in it. */
  dispose(): void
}

export interface ComponentHostOptions {
  /** How wide the frame is while it is out of sight, in CSS pixels. */
  width?: number
  /**
   * The element the frame fills, where the component is shown and used live. Without one the
   * frame is out of sight and only reports what components render.
   */
  container?: HTMLElement
}

/**
 * Starts a component host: a sandboxed frame with an opaque origin and no network, which compiles
 * and mounts the components it is sent and reports what they rendered. The editor never runs
 * their code and never takes their markup into its own document.
 */
export function createComponentHost(options: ComponentHostOptions = {}): ComponentHost {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.style.cssText = options.container
    ? 'position:absolute;inset:0;width:100%;height:100%;border:0;display:block'
    : // Laid out, since a component may measure itself, and out of sight.
      `position:fixed;left:-100000px;top:0;width:${options.width ?? HOST_WIDTH}px;height:800px;border:0;visibility:hidden;pointer-events:none`
  iframe.srcdoc = hostDocument(frameScript, document.baseURI)

  const ready = createDeferred<undefined>()
  const pending = new Map<string, Deferred<HostSuccess>>()
  let requests = 0

  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.source !== iframe.contentWindow || event.origin !== 'null') return
    const parsed = v.safeParse(hostFrameMessageSchema, event.data)
    if (!parsed.success) return
    const message = parsed.output
    if (message.type === HOST_READY) {
      ready.resolve(undefined)
      return
    }
    const waiting = pending.get(message.id)
    if (!waiting) return
    pending.delete(message.id)
    if (message.ok) waiting.resolve(message)
    else waiting.reject(new Error(message.error))
  }
  window.addEventListener('message', onMessage)
  ;(options.container ?? document.body).append(iframe)

  const send = (request: HostAction): Promise<HostSuccess> =>
    withDeadline(DEADLINE_MS.request, async () => {
      await ready.promise
      const id = `r${++requests}`
      const answer = createDeferred<HostSuccess>()
      pending.set(id, answer)
      iframe.contentWindow?.postMessage({ type: HOST_REQUEST, id, request }, '*')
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
    dispose() {
      window.removeEventListener('message', onMessage)
      for (const waiting of pending.values()) waiting.reject(new Error('The host was disposed.'))
      pending.clear()
      iframe.remove()
    }
  }
}
