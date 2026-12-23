import { stat } from 'node:fs/promises'

import lockfile from 'proper-lockfile'

import { hasErrorCode } from '@open-pencil/core/node/fs'
import { backoffDelay, MINUTE_MS, sleep, type Backoff } from '@open-pencil/std/timing'

/** How long a command waits for the others editing its file, which each load and save all of it. */
const TURN_WAIT_MS = 5 * MINUTE_MS

/** How often a waiting command looks whether its turn has come: a local check, so soon. */
const TURN_CHECKS: Backoff = { baseMs: 50, capMs: 500, jitter: true }

/**
 * How long after its last sign of life a command that was killed stops holding a file. A script
 * that never yields gives none either, so this is longer than one should run.
 */
const ABANDONED_MS = 2 * MINUTE_MS

/**
 * Holds `file`, or returns null in a folder that takes no new files, where nothing can hold it.
 * `onLost` runs when another command took the file over from a holder that looked abandoned.
 */
async function holdFile(file: string, onLost: () => void): Promise<(() => Promise<void>) | null> {
  const giveUp = AbortSignal.timeout(TURN_WAIT_MS)
  for (let attempt = 0; ; attempt++) {
    try {
      return await lockfile.lock(file, {
        stale: ABANDONED_MS,
        onCompromised: onLost
      })
    } catch (error) {
      if (hasErrorCode(error, 'EACCES', 'EPERM', 'EROFS')) return null
      if (!hasErrorCode(error, 'ELOCKED')) throw error
      if (giveUp.aborted) {
        throw new Error(`${file} is still being edited by another openpencil command; try again`, {
          cause: error
        })
      }
      await sleep(backoffDelay(attempt, TURN_CHECKS))
    }
  }
}

/** What tells one saved version of a file from another. */
async function versionOf(file: string): Promise<string> {
  const { ino, size, mtimeNs } = await stat(file, { bigint: true })
  return `${ino}:${size}:${mtimeNs}`
}

/**
 * Runs `work` in its turn among the commands that change `file`. `requireUnchanged` throws once
 * the turn was lost to another command, or a program that takes no turns, such as the app, has
 * changed the file since the turn began.
 */
export async function withFileTurn<T>(
  file: string,
  work: (requireUnchanged: () => Promise<void>) => Promise<T>
): Promise<T> {
  let lost = false
  const release = await holdFile(file, () => {
    lost = true
  })
  try {
    const version = await versionOf(file)
    return await work(async () => {
      if (lost) {
        throw new Error(
          `Another openpencil command took ${file} over while this one was busy; nothing was saved`
        )
      }
      if ((await versionOf(file)) === version) return
      throw new Error(`${file} was changed by another program meanwhile; nothing was saved`)
    })
  } finally {
    await release?.().catch((error: unknown) => {
      if (!hasErrorCode(error, 'ERELEASED')) throw error
    })
  }
}
