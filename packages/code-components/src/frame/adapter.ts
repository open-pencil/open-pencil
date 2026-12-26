import type { ComponentProp, SlotBox } from '../schema'

export type ComponentProps = Record<string, unknown>

export interface MountedComponent {
  /** The props the component declares, where its framework knows them at run time. */
  props: ComponentProp[]
  /** Renders the component again; `signal` gives up waiting for it, as `mount` does. */
  update(props: ComponentProps, slots: readonly SlotBox[], signal?: AbortSignal): Promise<void>
  unmount(): void
}

/** How one framework mounts a component in an element, behind one contract for every framework. */
export interface FrameworkAdapter {
  /**
   * Mounts `component` with its slot content and waits until it has rendered. `setup` is what
   * the frame's project gives every component of this framework around it, such as the plugins
   * an app installs or the providers it renders under, as the framework takes it. Once `signal`
   * aborts it stops waiting, takes the component down, and rejects with its reason.
   */
  mount(
    component: unknown,
    element: Element,
    props: ComponentProps,
    slots: readonly SlotBox[],
    setup?: unknown,
    signal?: AbortSignal
  ): Promise<MountedComponent>
  /** Whether `value`, something a module exports, is a component this framework mounts. */
  mounts(value: unknown): boolean
  /** The props `component` declares, known before it mounts, where its framework declares any. */
  declares?(component: unknown): ComponentProp[]
  /** What a component compiled in the frame may import, by module name. */
  modules: Record<string, unknown>
}

/** A component that failed to mount, with the props it declares, which it may have needed. */
export class ComponentMountError extends Error {
  constructor(
    message: string,
    readonly props: ComponentProp[]
  ) {
    super(message)
    this.name = 'ComponentMountError'
  }
}

/** The slot content goes to when it names none: a Vue default slot, React's `children`. */
export const DEFAULT_SLOT = 'default'

/** An element that stands in for a slot layer: a box of its size that keeps it in a flex row. */
export function slotElement(box: SlotBox) {
  return {
    key: box.id,
    id: box.id,
    style: { width: `${box.width}px`, height: `${box.height}px`, flex: 'none' }
  }
}
