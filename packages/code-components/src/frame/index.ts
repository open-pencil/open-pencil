/**
 * A component host frame's side of the protocol: mounts the components the editor asks for with
 * their framework and answers with what they rendered. How a component is found is the frame's
 * own: one compiles the source it is sent, another imports a module of the project it runs in.
 */
import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'

import {
  HOST_CHANGED,
  HOST_READY,
  HOST_RESULT,
  hostRequestSchema,
  type ComponentFramework,
  type HostResult,
  type HostSuccess,
  type MountAction,
  type ProjectComponent
} from '../schema'
import { ComponentMountError, type FrameworkAdapter, type MountedComponent } from './adapter'
import { snapshot } from './snapshot'

export type { ComponentProps, FrameworkAdapter, MountedComponent } from './adapter'

/** A component found for a mount request, ready for its framework. */
export interface LoadedComponent {
  /** The component itself, as its framework mounts it. */
  component: unknown
  /** Styles to add to the page while it is mounted, for a frame that compiled them. */
  css?: string
  /** The slots its source declares, where the frame read its source. */
  slots?: string[]
}

export interface ComponentFrameOptions {
  /** The element components mount in. */
  root: Element
  /** The frameworks this frame mounts with; a request for another is refused. */
  adapters: Partial<Record<ComponentFramework, FrameworkAdapter>>
  /** Finds the component a request names: compiles its source, or imports its module. */
  load(request: MountAction, adapter: FrameworkAdapter): Promise<LoadedComponent> | LoadedComponent
  /**
   * Whether a page at `origin` may ask this frame to mount components and read what they
   * rendered. A frame any page can load, such as one a dev server serves, names its editors;
   * a sandboxed frame only its creator holds takes every request.
   */
  accepts(origin: string): boolean
  /** What each framework's components mount with around them, as its adapter takes it. */
  setup?: Partial<Record<ComponentFramework, unknown>>
  /** The components the frame offers to be mounted, for one that runs a project's modules. */
  components?(): ProjectComponent[]
}

interface Mount {
  element: HTMLElement
  style: HTMLStyleElement
  component: MountedComponent
  /** The slots its source declares. */
  slots: string[]
}

type Answer = Pick<HostSuccess, 'snapshot' | 'props' | 'slots' | 'components'>

/** A frame that answers its editor. */
export interface ServedComponentHost {
  /** Tells the editor that what the frame's components render from changed. */
  changed(): void
  /** Stops answering and takes down what is mounted. */
  stop(): void
}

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
async function settled(element: Element): Promise<void> {
  await document.fonts.ready
  await Promise.all(Array.from(element.querySelectorAll('img'), loaded))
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

  function drop(id: string): void {
    const mount = mounts.get(id)
    if (!mount) return
    mounts.delete(id)
    mount.component.unmount()
    mount.element.remove()
    mount.style.remove()
  }

  async function answer(mount: Mount, reads: boolean | undefined): Promise<Answer> {
    await settled(mount.element)
    return {
      snapshot: reads === false ? undefined : await snapshot(mount.element),
      props: mount.component.props,
      slots: mount.slots
    }
  }

  async function mountComponent(action: MountAction): Promise<Answer> {
    drop(action.mount)
    const adapter = options.adapters[action.framework]
    if (!adapter) throw new Error(`This host mounts no ${action.framework} components.`)
    const loaded = await options.load(action, adapter)
    if (loaded.component === undefined) throw new Error('The file has no default export to mount.')
    const style = document.createElement('style')
    style.textContent = loaded.css ?? ''
    document.head.append(style)
    const element = document.createElement('div')
    options.root.append(element)
    try {
      const component = await adapter.mount(
        loaded.component,
        element,
        action.props,
        action.slots,
        options.setup?.[action.framework]
      )
      const mount = { element, style, component, slots: loaded.slots ?? [] }
      mounts.set(action.mount, mount)
      return await answer(mount, action.reads)
    } catch (error) {
      if (!mounts.has(action.mount)) {
        element.remove()
        style.remove()
      }
      // Its props go with the failure: one it requires and was not given may be why.
      throw new ComponentMountError(errorMessage(error), adapter.declares?.(loaded.component) ?? [])
    }
  }

  async function run(action: v.InferOutput<typeof hostRequestSchema>['request']): Promise<Answer> {
    if (action.action === 'unmount') {
      drop(action.mount)
      return {}
    }
    if (action.action === 'list') return { components: options.components?.() ?? [] }
    if (action.action === 'mount') return mountComponent(action)
    const mount = mounts.get(action.mount)
    if (!mount) throw new Error('The component is not mounted.')
    await mount.component.update(action.props, action.slots)
    return answer(mount, action.reads)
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
    void run(request).then(
      (result) => report({ type: HOST_RESULT, id, ok: true, ...result }),
      (error: unknown) =>
        report({
          type: HOST_RESULT,
          id,
          ok: false,
          error: errorMessage(error),
          props: error instanceof ComponentMountError ? error.props : undefined
        })
    )
  }
  addEventListener('message', onMessage)
  // Says nothing but that the frame listens, so it goes to whatever page holds the frame.
  parent.postMessage({ type: HOST_READY }, '*')
  return {
    changed() {
      if (editor !== undefined) parent.postMessage({ type: HOST_CHANGED }, editor)
    },
    stop() {
      stopped = true
      removeEventListener('message', onMessage)
      for (const id of Array.from(mounts.keys())) drop(id)
    }
  }
}
