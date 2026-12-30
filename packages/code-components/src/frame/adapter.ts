import type {
  CodeComponent,
  CodeComponentProp,
  CodeModuleExport,
  CodeSlotBox
} from '@open-pencil/scene-graph/code-components'

export type ComponentProps = CodeComponent['props']

export interface MountedComponent {
  /** The props the component declares, where its framework knows them at run time. */
  props: CodeComponentProp[]
  /** Renders the component again; `signal` gives up waiting for it, as `mount` does. */
  update(props: ComponentProps, slots: readonly CodeSlotBox[], signal?: AbortSignal): Promise<void>
  unmount(): void
}

/**
 * What a project's setup is told of the component it sets up, so one component gets a route or a
 * store's contents another does not.
 */
export interface SetupContext extends Partial<CodeModuleExport> {
  /**
   * Whether the component is shown live, to be used, rather than rendered once to be read as
   * layers: a project may hold its animations still for a read.
   */
  live: boolean
}

/** What a component is mounted with. */
export interface MountOptions {
  element: Element
  props: ComponentProps
  slots: readonly CodeSlotBox[]
  /**
   * What the frame's project gives every component of this framework around it, such as the
   * plugins an app installs or the providers it renders under, as the framework takes it.
   */
  setup?: unknown
  /** What `setup` is told of the component. */
  context: SetupContext
  signal?: AbortSignal
}

/** How one framework mounts a component in an element, behind one contract for every framework. */
export interface FrameworkAdapter {
  /**
   * Mounts `component` with its slot content and waits until it has rendered. Once the signal
   * aborts it stops waiting, takes the component down, and rejects with its reason.
   */
  mount(component: unknown, options: MountOptions): Promise<MountedComponent>
  /** Whether `value`, something a module exports, is a component this framework mounts. */
  mounts(value: unknown): boolean
  /** The props `component` declares, known before it mounts, where its framework declares any. */
  declares?(component: unknown): CodeComponentProp[]
  /** What a component compiled in the frame may import, by module name. */
  modules: Record<string, unknown>
}

/** An element that stands in for a slot layer: a box of its size that keeps it in a flex row. */
export function slotElement(box: CodeSlotBox) {
  return {
    key: box.id,
    id: box.id,
    style: { width: `${box.width}px`, height: `${box.height}px`, flex: 'none' }
  }
}

/** `value` as the plain data it holds, or nothing for a value a document cannot keep. */
export function plainData(value: unknown): { default?: unknown } {
  if (value === undefined) return {}
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? { default: JSON.parse(text) as unknown } : {}
  } catch {
    return {}
  }
}

/** What is known of a prop besides what its framework reads: its name, and any of the rest. */
export type KnownProp = Pick<CodeComponentProp, 'name'> & Partial<CodeComponentProp>

/**
 * What is known of each prop: each of `under` with what `over` says of it too, then the rest of
 * `over`. What `over` leaves unsaid of a prop stays as `under` has it.
 */
export function knownProps(under: readonly KnownProp[], over: readonly KnownProp[]): KnownProp[] {
  const byName = new Map(over.map((prop) => [prop.name, prop]))
  const names = new Set(under.map((prop) => prop.name))
  return [
    ...under.map((prop) => ({ ...prop, ...byName.get(prop.name) })),
    ...over.filter((prop) => !names.has(prop.name))
  ]
}

/**
 * The props a component declares: those its framework reads from it, each as `known` says where
 * that names it too, then the rest of `known`. What a project or its types say of a prop is said
 * on purpose, and a framework reads only what survives to run time; a prop neither says the
 * type of takes any value, and one neither requires is optional.
 */
export function declaredProps(
  read: readonly CodeComponentProp[],
  known: readonly KnownProp[]
): CodeComponentProp[] {
  return knownProps(read, known).map((prop) => ({ types: [], required: false, ...prop }))
}
