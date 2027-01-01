import type { RenderReply } from '../kit'

/** What a worker posts back for a page's rendering: its markup, or why it failed. */
export function renderReply(rendering: Promise<string>): Promise<RenderReply> {
  return rendering.then(
    (html) => ({ html }),
    (error: unknown) => ({
      error: error instanceof Error ? (error.stack ?? error.message) : String(error)
    })
  )
}
