import type { ProjectComponent } from '@open-pencil/code-components/schema'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readCodeComponent } from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'

/** What hears that a project's files changed, so its components may render otherwise now. */
const projectListeners = new Set<() => void>()

/** Calls `listener` whenever a project whose components were rendered changes; returns a stop. */
export function onProjectChanged(listener: () => void): () => void {
  projectListeners.add(listener)
  return () => projectListeners.delete(listener)
}

/** Tells everything that follows the project that its files changed. */
export function projectChanged(): void {
  for (const listener of projectListeners) listener()
}

/** The code instances whose component is a project's module. */
export function projectCodeInstances(graph: SceneGraph): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.type === 'COMPONENT_RENDER' && readCodeComponent(node)?.module !== undefined
  )
}

/**
 * The components the project at the settings' dev server offers. It rejects when no dev server
 * with the plugin answers there.
 */
export async function projectComponents(): Promise<ProjectComponent[]> {
  const { projectHostName } = await import('@/app/code/components/host')
  const { hostAnswered, startedHost, stopHost } = await import('@/app/code/components/host/pool')
  const name = projectHostName()
  const host = startedHost(name, projectChanged)
  try {
    const offered = await host.list()
    hostAnswered(host)
    return offered
  } catch (error) {
    // A frame of a server that was not there never answers: the next try starts another.
    stopHost(name, host)
    throw error
  }
}

/**
 * Starts following the project at the settings' dev server when `graph` has components of one,
 * so a change to its files draws them again: a project's host tells of changes only once asked
 * something, which a document whose layers are all drawn never does. A host that has answered
 * is left as it is; one that never did, or was taken down since, as after its server stopped
 * answering, is asked again, which takes it down for the next try when it stays silent.
 */
export async function followProject(graph: SceneGraph): Promise<void> {
  if (projectCodeInstances(graph).length === 0) return
  const { projectHostName } = await import('@/app/code/components/host')
  const { isHostFollowed } = await import('@/app/code/components/host/pool')
  if (isHostFollowed(projectHostName())) return
  try {
    await projectComponents()
  } catch (error) {
    // No dev server there now: its components stay as drawn, and say so when drawn again.
    console.warn('[code-components] The project is not followed:', errorMessage(error))
  }
}
