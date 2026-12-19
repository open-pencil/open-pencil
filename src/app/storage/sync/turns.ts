import { createMutex } from '@open-pencil/std/async'

/**
 * One engine pumps the shared queue at a time, across the app's windows: a pump picks a job, sends
 * it, and records what came of it before another window's engine looks at the queue. Saves,
 * conflict choices and opens never wait on it, so only uploads queue behind an upload.
 */
const SYNC_ENGINE_LOCK = 'open-pencil:storage:sync-engine'

/** Runs `pump` in its turn among the engines of every window. */
export type EngineTurns = (pump: () => Promise<void>) => Promise<void>

/** Without Web Locks, engines take turns within this window only, as each window did before. */
const inThisWindow = createMutex()

/** Turns tests give the engine, as when windows share one; none for the device's own. */
let injected: EngineTurns | null = null

/** Runs `pump` once no other window's engine is pumping: under a Web Lock where there are some. */
export function inEngineTurn(pump: () => Promise<void>): Promise<void> {
  if (injected) return injected(pump)
  const locks: LockManager | undefined =
    typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? locks.request(SYNC_ENGINE_LOCK, pump) : inThisWindow.run(pump)
}

/** Has the engine take its turns through `next`, as tests share one between windows. */
export function setEngineTurnsForTests(next: EngineTurns | null): void {
  injected = next
}
