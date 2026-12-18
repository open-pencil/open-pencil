/** The latest generator refresh, settled however it ended. */
let refreshing: Promise<void> = Promise.resolve()

/** Notes a refresh of the generators under way, and passes it on. */
export function trackGeneratorRefresh(work: Promise<void>): Promise<void> {
  refreshing = work.catch(() => undefined)
  return work
}

/**
 * Resolves once no refresh is under way, so what generates is the Design model's own and not the
 * nothing a refresh installs while it reads the provider. Kept apart from the generators, which
 * load with the chat, so the automation bridge can wait on it at startup.
 */
export async function generatorsSettled(): Promise<void> {
  let awaited: Promise<void>
  do {
    awaited = refreshing
    await awaited
  } while (awaited !== refreshing)
}
