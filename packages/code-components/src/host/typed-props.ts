import { isEqual } from 'es-toolkit'

import {
  codeModuleExportKey,
  type CodeComponentProp,
  type CodeModuleExport
} from '@open-pencil/scene-graph/code-components'
import { DEADLINE_MS, untilAborted } from '@open-pencil/std/timing'

/**
 * How long a mount waits to be told what its component's types say: half the time it has, since
 * the first read of a large project takes its server a few seconds and the render needs the rest.
 */
const TYPED_PROPS_WAIT_MS = DEADLINE_MS.request / 2

/**
 * The props the types of a project's components declare. `ask` gets those of one
 * component, and nothing when its server does not say.
 * A mount goes on with what was last known once it has waited `waitMs`; an answer that comes
 * after and says otherwise calls `onLate`, so what mounted without it is drawn again.
 */
export function createTypedProps(
  ask: (component: CodeModuleExport) => Promise<CodeComponentProp[] | undefined>,
  onLate: () => void,
  waitMs = TYPED_PROPS_WAIT_MS
): (component: CodeModuleExport) => Promise<CodeComponentProp[]> {
  // Kept for when the server does not answer: a list that came back empty then would take the
  // props the editor already shows away.
  const last = new Map<string, CodeComponentProp[]>()
  return async (component) => {
    const key = codeModuleExportKey(component)
    const known = () => last.get(key) ?? []
    const waited = AbortSignal.timeout(waitMs)
    const answered = (async () => {
      const read = await ask(component)
      if (!read) return
      const news = !isEqual(read, known())
      last.set(key, read)
      if (waited.aborted && news) onLate()
    })()
    // Past the wait, or when asking fails, the mount goes on with what is known.
    await untilAborted(answered, waited).catch(() => undefined)
    return known()
  }
}
