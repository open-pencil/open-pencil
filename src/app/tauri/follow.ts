import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import * as v from 'valibot'

/**
 * Follows a value the desktop side keeps and announces when it changes, such as the GTK theme's
 * window buttons: it listens for `event` before it reads `command`, so a change in between still
 * arrives, and a read that answers after an announcement does not undo it. Values that do not
 * match `schema` are left out.
 */
export async function followDesktopValue<Schema extends v.GenericSchema>(
  command: string,
  event: string,
  schema: Schema,
  apply: (value: v.InferOutput<Schema>) => void
): Promise<void> {
  const announcements = { seen: false }
  const take = (value: unknown) => {
    const result = v.safeParse(schema, value)
    if (result.success) apply(result.output)
  }
  await listen(event, (message) => {
    announcements.seen = true
    take(message.payload)
  })
  const value = await invoke(command)
  if (!announcements.seen) take(value)
}
