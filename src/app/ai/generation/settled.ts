import { createDeferred } from '@open-pencil/std/async'

/** The latest generator refresh, settled however it ended. */
let refreshing: Promise<void> = Promise.resolve()
/** Resolves when a newer refresh takes the latest's place, so waiters move on to it. */
let superseded = createDeferred<undefined>()

/** Notes a refresh of the generators under way, and passes it on. */
export function trackGeneratorRefresh(work: Promise<void>): Promise<void> {
  refreshing = work.catch(() => undefined)
  const previous = superseded
  superseded = createDeferred<undefined>()
  previous.resolve(undefined)
  return work
}

/**
 * Resolves once no refresh is under way, so what generates is the Design model's own and not the
 * nothing a refresh installs while it reads the provider. A refresh a newer one replaced is not
 * waited out. Kept apart from the generators, which load with the chat, so the automation bridge
 * can wait on it at startup.
 */
export async function generatorsSettled(): Promise<void> {
  let awaited: Promise<void>
  do {
    awaited = refreshing
    await Promise.race([awaited, superseded.promise])
  } while (awaited !== refreshing)
}
