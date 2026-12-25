import * as v from 'valibot'

import { ComponentRenderError } from '@open-pencil/code-components'
import type { ProjectComponent } from '@open-pencil/code-components/schema'
import type { Editor } from '@open-pencil/core'
import {
  createCodeInstance,
  setCodeInstanceLayers,
  type CodeComponentRender
} from '@open-pencil/core/code-components'
import { arrangeLayers, computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentFramework,
  codeComponentSchema,
  projectCodeComponent,
  type CodeComponent,
  type CodeComponentProp
} from '@open-pencil/scene-graph/code-components'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'
import { computeBounds } from '@open-pencil/scene-graph/geometry'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'

import { freePlace } from '@/app/code/components/free-place'
import { assertEditable, renderedLayers } from '@/app/code/components/instances'

/**
 * Places a component file on the current page as a code instance, its top-left corner at
 * `point`, drawn as it renders without props; the instance's id.
 */
export async function placeCodeComponent(
  editor: Editor,
  file: { name: string; source: string },
  point: Vector
): Promise<string> {
  const framework = codeComponentFramework(file.name)
  if (!framework) throw new Error(`${file.name} is not a Vue or React component file`)
  const component = { framework, filename: file.name, source: file.source, props: {} }
  const placement = placementAt(editor, point)
  assertEditable(editor)
  const [id] = await placeRendered(editor, placement, [await renderComponent(component)])
  return id
}

/** Where components are placed: a point of the document and page shown when it was asked for. */
interface Placement {
  graph: SceneGraph
  pageId: string
  point: Vector
  /**
   * How they go at `point`: with their top-left corner there, centred on it, or centred on it
   * where that covers nothing and beside what is there otherwise.
   */
  fit: 'corner' | 'centre' | 'free'
}

const placementAt = (
  editor: Editor,
  point: Vector,
  fit: Placement['fit'] = 'corner'
): Placement => ({ graph: editor.graph, pageId: editor.state.currentPageId, point, fit })

/** A project's component as the Assets panel offers it. */
export type OfferedComponent = Pick<ProjectComponent, 'module' | 'export'>

export interface PlacedProjectComponents {
  /** The instances placed, in the order they were asked for. */
  ids: string[]
  /** The components that did not render, each with why. */
  failed: { component: OfferedComponent; error: unknown }[]
}

/**
 * Places a project's components, each named by its module and the name the module exports it by,
 * on the current page as code instances, drawn as they render without props. Several are packed
 * together, in one undo step. Dropped at a point they are centred on it; placed in the view they
 * move nothing and cover nothing: they go to its centre where that is free, or beside what is
 * there, and the view follows them.
 */
export async function placeProjectComponents(
  editor: Editor,
  offered: readonly OfferedComponent[],
  center: Vector,
  { dropped = false } = {}
): Promise<PlacedProjectComponents> {
  const placement = placementAt(editor, center, dropped ? 'centre' : 'free')
  assertEditable(editor)
  const rendered: RenderedComponent[] = []
  const failed: PlacedProjectComponents['failed'] = []
  for (const component of offered) {
    try {
      rendered.push(await renderProjectComponent(component))
    } catch (error) {
      failed.push({ component, error })
    }
  }
  const ids = rendered.length > 0 ? await placeRendered(editor, placement, rendered) : []
  if (!dropped && editor.state.currentPageId === placement.pageId) editor.revealNodes(ids)
  return { ids, failed }
}

/** A component and what it rendered, ready to be placed. */
interface RenderedComponent {
  component: CodeComponent
  render: CodeComponentRender
}

async function renderComponent(component: CodeComponent): Promise<RenderedComponent> {
  // A layer keeps only a component its data can be read back from.
  const valid = v.parse(codeComponentSchema, component)
  return { component: valid, render: await renderedLayers(valid) }
}

async function renderProjectComponent(offered: OfferedComponent): Promise<RenderedComponent> {
  const component = projectCodeComponent(offered.module, {}, offered.export)
  if (!component) throw new Error(`${offered.module} is not a Vue or React component file`)
  try {
    return await renderComponent(component)
  } catch (error) {
    // A component that needs props it was not given is placed with an empty value for each.
    const props = error instanceof ComponentRenderError ? requiredProps(error.props) : {}
    if (Object.keys(props).length === 0) throw error
    return renderComponent({ ...component, props })
  }
}

/** An empty value of each type a prop may declare, which a component placed without props gets. */
const EMPTY_PROP_VALUES: Record<string, (name: string) => unknown> = {
  // Its own name, so the text it becomes is there to see.
  String: (name) => name,
  Number: () => 0,
  Boolean: () => false,
  Array: () => [],
  Object: () => ({})
}

/**
 * A value for each prop among `declared` that is required and has no default to render with:
 * the first of the values it names, else an empty one of the first type it declares.
 */
function requiredProps(declared: readonly CodeComponentProp[]): CodeComponent['props'] {
  const props: CodeComponent['props'] = {}
  for (const prop of declared) {
    if (!prop.required || prop.default !== undefined) continue
    const type = prop.types.at(0)
    if (prop.options !== undefined && prop.options.length > 0) props[prop.name] = prop.options[0]
    else if (type !== undefined && Object.hasOwn(EMPTY_PROP_VALUES, type)) {
      props[prop.name] = EMPTY_PROP_VALUES[type](prop.name)
    }
  }
  return props
}

/** The room left between a placed component and what it is placed beside. */
const PLACED_GAP = 40

/** Where layers in `box` go for `placement`, among the `others` on its page. */
function placedCorner({ point, fit }: Placement, box: Rect, others: readonly Rect[]): Vector {
  if (fit === 'corner') return point
  const centred = { ...box, x: point.x - box.width / 2, y: point.y - box.height / 2 }
  return fit === 'free' ? freePlace(centred, others, PLACED_GAP) : centred
}

/**
 * Places components that rendered where `placement` says, several packed together, as one undo
 * step. A document or page that went away while they rendered gets nothing.
 */
async function placeRendered(
  editor: Editor,
  placement: Placement,
  components: readonly RenderedComponent[]
): Promise<string[]> {
  const { graph, pageId } = placement
  if (editor.graph !== graph || !graph.getNode(pageId)) {
    throw new Error('The page the component was placed on is no longer open')
  }
  assertEditable(editor)
  const boundsOf = (nodes: readonly SceneNode[]) =>
    nodes.map((node) => getAxisAlignedWorldBounds(node, graph))
  const options = { label: 'Place component', selection: 'restore', pageId } as const
  // Rendered before the edit, so edits made meanwhile stay out of its undo step.
  const ids = await editor.recordEditAsync(options, async () => {
    // Connectors run between layers and leave the room around them free.
    const others = boundsOf(
      graph.getChildren(pageId).filter((node) => node.visible && node.type !== 'CONNECTOR')
    )
    const placed = components.map(({ component, render }) => {
      const { id } = createCodeInstance(graph, pageId, component, placement.point)
      setCodeInstanceLayers(graph, id, render)
      return id
    })
    computeAllLayouts(graph, pageId)
    if (placed.length > 1) await arrangeLayers(graph, placed, { layout: 'pack' })
    const instances = placed.map((id) => graph.getNode(id)).filter((node) => node !== undefined)
    const box = computeBounds(boundsOf(instances))
    const corner = placedCorner(placement, box, others)
    for (const { id, x, y } of instances) {
      graph.updateNode(id, { x: x + corner.x - box.x, y: y + corner.y - box.y })
    }
    if (editor.state.currentPageId === pageId) editor.select(placed)
    return placed
  })
  editor.requestRender()
  return ids
}
