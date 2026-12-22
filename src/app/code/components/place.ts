import * as v from 'valibot'

import { ComponentRenderError } from '@open-pencil/code-components'
import type { ProjectComponent } from '@open-pencil/code-components/schema'
import type { Editor } from '@open-pencil/core'
import { createCodeInstance, setCodeInstanceLayers } from '@open-pencil/core/code-components'
import { computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  codeComponentFramework,
  codeComponentSchema,
  projectCodeComponent,
  type CodeComponent,
  type CodeComponentProp
} from '@open-pencil/scene-graph/code-components'
import type { Vector } from '@open-pencil/scene-graph/primitives'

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
  return placeComponent(editor, placementAt(editor, point), component)
}

/** Where a component is placed: a point of the document and page shown when it was asked for. */
interface Placement {
  graph: SceneGraph
  pageId: string
  point: Vector
  /** Whether `point` is the component's centre, not its top-left corner. */
  centred: boolean
}

const placementAt = (editor: Editor, point: Vector, centred = false): Placement => ({
  graph: editor.graph,
  pageId: editor.state.currentPageId,
  point,
  centred
})

/**
 * Places a project's component, named by its module and the name the module exports it by, on
 * the current page as a code instance centred on `center`, drawn as it renders without props;
 * the instance's id.
 */
export async function placeProjectComponent(
  editor: Editor,
  offered: Pick<ProjectComponent, 'module' | 'export'>,
  center: Vector
): Promise<string> {
  const component = projectCodeComponent(offered.module, {}, offered.export)
  if (!component) throw new Error(`${offered.module} is not a Vue or React component file`)
  // One place for both tries: `center` is a point of the page shown now.
  const placement = placementAt(editor, center, true)
  try {
    return await placeComponent(editor, placement, component)
  } catch (error) {
    // A component that needs props it was not given is placed with an empty value for each.
    const props = error instanceof ComponentRenderError ? requiredProps(error.props) : {}
    if (Object.keys(props).length === 0) throw error
    return placeComponent(editor, placement, { ...component, props })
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

/** A value for each prop among `declared` that is required, by the first type it declares. */
function requiredProps(declared: readonly CodeComponentProp[]): CodeComponent['props'] {
  const props: CodeComponent['props'] = {}
  for (const prop of declared) {
    const type = prop.types.at(0)
    if (!prop.required || type === undefined || !Object.hasOwn(EMPTY_PROP_VALUES, type)) continue
    props[prop.name] = EMPTY_PROP_VALUES[type](prop.name)
  }
  return props
}

/**
 * Places `component` where `placement` says. A document or page that went away while the
 * component rendered gets nothing.
 */
async function placeComponent(
  editor: Editor,
  { graph, pageId, point, centred }: Placement,
  component: CodeComponent
): Promise<string> {
  assertEditable(editor)
  // A layer keeps only a component its data can be read back from.
  const valid = v.parse(codeComponentSchema, component)
  // Rendered before the edit, so edits made meanwhile stay out of its undo step.
  const layers = await renderedLayers(valid)
  if (editor.graph !== graph || !graph.getNode(pageId)) {
    throw new Error('The page the component was placed on is no longer open')
  }
  assertEditable(editor)
  // Its own step: a batch open by now, as a picker drag's, belongs to another edit.
  const placement = {
    label: 'Place component',
    selection: 'restore',
    pageId,
    ownStep: true
  } as const
  const id = editor.recordEdit(placement, () => {
    const instance = createCodeInstance(graph, pageId, valid, point)
    setCodeInstanceLayers(graph, instance.id, layers)
    computeAllLayouts(graph, pageId)
    const placed = graph.getNode(instance.id)
    if (centred && placed) {
      graph.updateNode(instance.id, {
        x: point.x - placed.width / 2,
        y: point.y - placed.height / 2
      })
    }
    if (editor.state.currentPageId === pageId) editor.select([instance.id])
    return instance.id
  })
  editor.requestRender()
  return id
}
