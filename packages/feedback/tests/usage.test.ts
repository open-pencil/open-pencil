import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { requestSnapshot, trustAccessKey } from '#feedback-tests/access'
import { createTestService, type TestService } from '#feedback-tests/harness'
import type { CryptoKey } from 'jose'

let service: TestService
let signingKey: CryptoKey

const POSTHOG_QUERY = 'https://eu.posthog.com/api/projects/267806/query/'
const NOW = new Date('2026-10-20T12:00:00.000Z')

/** The snapshot through the typed client, as the dashboard asks for it. */
const snapshot = (start = '2026-10-14', end = '2026-10-20') =>
  requestSnapshot(service, signingKey, NOW, start, end)

/** PostHog answers the usage query, the daily installs, and the retention query. */
function answerPostHog() {
  service.respond(POSTHOG_QUERY, (call) => {
    const body = String(call.init?.body)
    if (body.includes('INNER JOIN'))
      return Response.json({
        results: [
          ['2026-10-14', 0, 28],
          ['2026-10-14', 1, 9],
          ['2026-10-14', 3, 3],
          ['2026-10-15', 0, 59]
        ]
      })
    if (body.includes('AS day'))
      return Response.json({
        results: [
          ['installs', '2026-10-14', 30],
          ['installs', '2026-10-15', 68]
        ]
      })
    return Response.json({
      results: [
        ['unique', '', 216],
        ['document_opened', 'fig', 496],
        ['document_opened', 'pen', 19],
        ['ai_reply_finished', 'openrouter', 22],
        ['ai_reply_finished', 'openai-compatible', 85],
        ['campaign_shown', 'donation prompt', 24],
        ['campaign_dismissed', 'donation prompt', 16],
        ['campaign_acted', 'donation prompt', 2],
        ['campaign_shown', 'cloud-trial share', 40],
        ['campaign_shown', 'retired nowhere', 5],
        ['donate_clicked', 'menu', 3],
        ['donate_clicked', 'settings', 4]
      ]
    })
  })
}

beforeAll(async () => {
  service = await createTestService()
  signingKey = (await trustAccessKey(service)).signingKey
})

beforeEach(() => {
  service.setNow(NOW)
  answerPostHog()
})

afterAll(async () => {
  await service.dispose()
})

describe('metrics usage from PostHog', () => {
  test('usage comes from PostHog with a read-only personal key', async () => {
    const { usage } = await snapshot()
    expect(usage).toEqual({
      installs: 216,
      daily: [
        { day: '2026-10-14', installs: 30 },
        { day: '2026-10-15', installs: 68 }
      ],
      // Every finished day since the first one, up to 2026-10-19, zeros included.
      retention: [
        { cohort: '2026-10-14', values: [28, 9, 0, 3, 0, 0] },
        { cohort: '2026-10-15', values: [59, 0, 0, 0, 0] }
      ],
      documents: [
        { name: 'fig', value: 496 },
        { name: 'pen', value: 19 }
      ],
      exports: [],
      aiProviders: [
        { name: 'openai-compatible', value: 85 },
        { name: 'openrouter', value: 22 }
      ],
      // A placement this Worker does not know is left out rather than failing the page.
      campaigns: [
        { campaign: 'cloud-trial', placement: 'share', shown: 40, dismissed: 0, acted: 0 },
        { campaign: 'donation', placement: 'prompt', shown: 24, dismissed: 16, acted: 2 }
      ],
      donations: [
        { source: 'settings', clicks: 4 },
        { source: 'menu', clicks: 3 }
      ]
    })
    const call = service.fetchCalls.findLast((candidate) => candidate.url === POSTHOG_QUERY)
    expect(new Headers(call?.init?.headers).get('Authorization')).toBe('Bearer phx_test')
  })

  test('retention starts from finished days and watches them past the range to the last one', async () => {
    await snapshot('2026-10-14', '2026-10-16')
    const retention = service.fetchCalls
      .filter((call) => call.url === POSTHOG_QUERY)
      .map((call) => String(call.init?.body))
      .findLast((body) => body.includes('INNER JOIN'))
    expect(retention).toContain("f.first_day <= toDate('2026-10-16')")
    expect(retention).toContain("toDate(e.timestamp) <= toDate('2026-10-19')")
    // Any usage counts as coming back, not only a launch.
    for (const event of ['app_opened', 'document_opened', 'ai_reply_finished'])
      expect(retention).toMatch(new RegExp(`e\\.event IN \\([^)]*'${event}'`))
    // PostHog returns 100 rows unless the query names more, and every row counts.
    expect(retention).toContain('LIMIT 50000')
  })

  test('queries that can pass 100 rows name their own limit, in a form PostHog accepts', async () => {
    const before = service.fetchCalls.length
    await snapshot()
    const queries = service.fetchCalls
      .slice(before)
      .filter((call) => call.url === POSTHOG_QUERY)
      .map((call) => String(call.init?.body))
    const daily = queries.find((body) => body.includes('AS day'))
    expect(daily).toContain('LIMIT 50000')
    // `SELECT *` over a subquery drops its constant columns, such as each row's kind, so no
    // query is wrapped in one.
    for (const body of queries) expect(body).not.toContain('SELECT * FROM (')
  })

  test('an answer PostHog cut short leaves usage empty rather than counting zeros', async () => {
    service.respond(POSTHOG_QUERY, () => Response.json({ results: [], hasMore: true }))
    expect((await snapshot()).usage).toBeNull()
  })

  test('an answer that fills the row limit counts as cut short', async () => {
    const full = Array.from({ length: 50_000 }, (_, index) => ['2026-10-14', index, 1])
    service.respond(POSTHOG_QUERY, (call) =>
      String(call.init?.body).includes('INNER JOIN')
        ? Response.json({ results: full })
        : Response.json({ results: [] })
    )
    expect((await snapshot()).usage).toBeNull()
  })

  test('a range of only today asks for no retention, as no first day has finished', async () => {
    const before = service.fetchCalls.length
    const { usage } = await snapshot('2026-10-20', '2026-10-20')
    expect(usage?.retention).toEqual([])
    const bodies = service.fetchCalls
      .slice(before)
      .filter((call) => call.url === POSTHOG_QUERY)
      .map((call) => String(call.init?.body))
    expect(bodies.some((body) => body.includes('INNER JOIN'))).toBe(false)
  })

  test('PostHog failing leaves usage empty and the rest of the page intact', async () => {
    service.respond(POSTHOG_QUERY, () => new Response('busy', { status: 503 }))
    const result = await snapshot()
    expect(result.usage).toBeNull()
    expect(result.dailyActive).toHaveLength(7)
  })
})
