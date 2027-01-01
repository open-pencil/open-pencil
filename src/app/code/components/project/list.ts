import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue'

import type { ProjectComponent } from '@open-pencil/code-components/schema'

import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import { onProjectChanged, projectComponents } from '@/app/code/components/project/follow'

/**
 * The components the project at the settings' dev server offers, kept current as the project's
 * files and the server's address change. No dev server answering there, as when none runs, is
 * a project that offers nothing.
 */
export function useProjectComponents(): Readonly<ShallowRef<ProjectComponent[]>> {
  const components = shallowRef<ProjectComponent[]>([])
  let asked = 0
  async function load(): Promise<void> {
    const current = ++asked
    const found = await projectComponents().catch((): ProjectComponent[] => [])
    if (current === asked) components.value = found
  }
  watch(codeComponentsDevServer, load, { immediate: true })
  onScopeDispose(onProjectChanged(() => void load()))
  return components
}
