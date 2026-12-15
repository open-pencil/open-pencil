import { invoke } from '@tauri-apps/api/core'
import { Update } from '@tauri-apps/plugin-updater'

import { toError } from '@open-pencil/std/errors'
import { DEADLINE_MS, isDeadline, withDeadline } from '@open-pencil/std/timing'

import type { UpdateChannel } from './channel'

/**
 * How long a check may take before it fails, so neither the editor nor the Software Update window
 * waits on it forever. The desktop's request gives up sooner on its own (`CHECK_TIMEOUT` in
 * `desktop/src/updates.rs`); this also ends a check whose answer never reaches the webview.
 */
export const UPDATE_CHECK_DEADLINE_MS = DEADLINE_MS.slowRequest

/** What the desktop's `check_for_update` returns, as the updater plugin's own check does. */
interface UpdateMetadata {
  rid: number
  currentVersion: string
  version: string
  date?: string
  body?: string
  rawJson: Record<string, unknown>
}

/**
 * Checks the channel's feed. On the other channel than the installed build's, its newest build
 * counts as an update even when older, so switching to stable takes effect at the next check.
 * The plugin downloads and installs the result as it does its own check's (`desktop/src/updates.rs`).
 */
export async function checkUpdateChannel(
  channel: UpdateChannel,
  deadlineMs: number = UPDATE_CHECK_DEADLINE_MS
): Promise<Update | null> {
  const asked = invoke<UpdateMetadata | null>('check_for_update', { channel })
  try {
    // The desktop refuses with its error's text; as an `Error` it keeps that text past the deadline.
    const metadata = await withDeadline(deadlineMs, () =>
      asked.catch((error: unknown) => {
        throw toError(error)
      })
    )
    return metadata ? new Update(metadata) : null
  } catch (error) {
    // An answer after the deadline still holds an update on the Rust side, which nobody will use.
    if (isDeadline(error)) {
      void asked.then(
        (late) => (late ? new Update(late).close() : undefined),
        () => undefined
      )
    }
    throw error
  }
}
