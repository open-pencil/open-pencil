import { pick } from 'es-toolkit/object'

import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { INSTANCE_ROOT_FOLLOWED_FIELDS } from './fields'
import { instanceMainComponent } from './main-component'

export function sourceWithEffectiveComponent(
  graph: SceneGraph,
  source: SceneNode,
  target: SceneNode
): SceneNode {
  if (source.type !== 'INSTANCE' || target.type !== 'INSTANCE') return source
  const original = instanceMainComponent(graph, source)
  const effective = instanceMainComponent(graph, target)
  if (!original || !effective || original.id === effective.id) return source
  const fillBindings = <T>(from: Record<string, T>, to: Record<string, T>): Record<string, T> =>
    Object.fromEntries([
      ...Object.entries(from).filter(([key]) => !key.startsWith('fills/')),
      ...Object.entries(to).filter(([key]) => key.startsWith('fills/'))
    ])
  return {
    ...source,
    ...pick(effective, INSTANCE_ROOT_FOLLOWED_FIELDS),
    fills: effective.fills,
    fillStyleId: effective.fillStyleId,
    boundVariables: fillBindings(source.boundVariables, effective.boundVariables),
    variableBindingScales: fillBindings(
      source.variableBindingScales,
      effective.variableBindingScales
    )
  }
}
