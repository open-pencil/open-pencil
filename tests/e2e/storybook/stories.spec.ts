import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

const storyIndexSchema = v.object({
  entries: v.record(v.string(), v.object({ id: v.string(), type: v.string() }))
})

/** How long one story may take to render and run its play function. */
const STORY_TIMEOUT_MS = 20_000

/** Each story is checked in both app themes, since their tokens meet contrast separately. */
const THEMES = ['dark', 'light'] as const

// Storybook's index exists only once its server runs, after Playwright has collected tests,
// so one test walks every story and reports each failure separately.
test('every story renders, passes its play function, and meets axe in both themes', async ({
  page,
  request
}) => {
  const text = await (await request.get('/index.json')).text()
  const index = v.parse(v.pipe(v.string(), v.parseJson(), storyIndexSchema), text)
  const stories = Object.values(index.entries).filter((entry) => entry.type === 'story')
  test.setTimeout(stories.length * THEMES.length * STORY_TIMEOUT_MS)
  expect(stories.length).toBeGreaterThan(0)

  for (const theme of THEMES) {
    for (const story of stories) {
      await page.goto(`/iframe.html?id=${story.id}&viewMode=story&globals=theme:${theme}`)
      // The preview sets up its channel in a script that can run after the page has loaded.
      await page.waitForFunction(() => '__STORYBOOK_ADDONS_CHANNEL__' in window)
      expect.soft(await storyOutcome(page), `${story.id} (${theme})`).toBe('ok')
    }
  }
})

/** 'ok', or the first failure the open story reports. */
function storyOutcome(page: Page): Promise<string> {
  return page.evaluate(
    (timeout) =>
      new Promise<string>((resolve) => {
        const channel: unknown = Reflect.get(window, '__STORYBOOK_ADDONS_CHANNEL__')
        if (typeof channel !== 'object' || channel === null || !('on' in channel)) {
          resolve('Storybook channel is missing')
          return
        }
        const on = channel.on as (event: string, listener: (detail?: unknown) => void) => void
        const last = (channel as { last?: (event: string) => unknown }).last
        // Exceptions name what failed. storyFinished comes last, after afterEach, and its
        // reporters say whether anything else failed, axe's naming the rules it found broken.
        const failures: string[] = []
        const record = (kind: string) => (detail?: unknown) => {
          const message = detail instanceof Object && 'message' in detail ? detail.message : detail
          failures.push(`${kind}: ${String(message)}`)
        }
        const finish = (detail?: unknown) => {
          const reporters =
            detail instanceof Object && 'reporters' in detail && Array.isArray(detail.reporters)
              ? detail.reporters
              : []
          for (const report of reporters) {
            const { type, status, result } = report as {
              type?: unknown
              status?: unknown
              result?: {
                violations?: { id: string; nodes: { target: unknown }[] }[]
              }
            }
            if (status !== 'failed') continue
            const violations = (result?.violations ?? []).map(
              (violation) =>
                `${violation.id} at ${violation.nodes.map((node) => String(node.target)).join(', ')}`
            )
            failures.push(
              `${String(type)} report failed${violations.length ? `: ${violations.join('; ')}` : ''}`
            )
          }
          resolve(failures[0] ?? 'ok')
        }
        const listeners: [string, (detail?: unknown) => void][] = [
          ['playFunctionThrewException', record('play function')],
          ['storyThrewException', record('render')],
          ['storyErrored', record('story')],
          ['storyFinished', finish]
        ]
        // The channel does not replay events, so ones sent before this point come from `last`,
        // read in the same task as the listeners attach so that none is missed or counted twice.
        for (const [event, listener] of listeners) {
          on.call(channel, event, listener)
          const sent: unknown = last?.call(channel, event)
          if (Array.isArray(sent)) listener(sent[0])
        }
        setTimeout(() => resolve('timed out'), timeout)
      }),
    STORY_TIMEOUT_MS
  )
}
