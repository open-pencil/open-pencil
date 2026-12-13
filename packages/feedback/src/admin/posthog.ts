import {
  CAMPAIGN_PLACEMENTS,
  DONATION_SOURCES,
  type MetricsQuery,
  type MetricsUsage,
  type RankedCount,
  usageEventSchema
} from '#feedback/contract'
import type { FeedbackBindings, FeedbackServices } from '#feedback/env'
import { type CalendarDate, minDate, parseDate } from '@internationalized/date'
import { groupBy, orderBy } from 'es-toolkit'
import * as v from 'valibot'

import { compareCodeUnits } from '@open-pencil/std/strings'
import { DEADLINE_MS } from '@open-pencil/std/timing'

const QUERY_TIMEOUT_MS = DEADLINE_MS.slowRequest

const usageRowSchema = v.tuple([v.string(), v.string(), v.number()])
const retentionRowSchema = v.tuple([v.string(), v.number(), v.number()])

/**
 * The range's days as SQL date literals. Both are validated `YYYY-MM-DD` strings by the time
 * they get here (`MetricsQuerySchema`), so nothing else can reach the query text.
 */
export const dayRange = ({ start, end }: MetricsQuery, column = 'toDate(timestamp)') =>
  `${column} >= toDate('${start}') AND ${column} <= toDate('${end}')`

const CAMPAIGN_EVENTS = ['campaign_shown', 'campaign_dismissed', 'campaign_acted'] as const

/**
 * Every event an install sends while it is used, as a HogQL list. The app sends `app_opened` only
 * at launch, so a desktop app left open for days shows up in these, not in launches.
 */
const USAGE_EVENTS = usageEventSchema.options
  .map((option) => `'${option.entries.name.literal}'`)
  .join(', ')

/** The most rows PostHog returns for one query; without a limit of its own a query gets 100. */
const MAX_ROWS = 50_000

/**
 * Installs that used the app each day. A long range has more days than PostHog's default of
 * 100 rows, so this query names its own limit, which a single SELECT can.
 */
function dailyQuery(range: MetricsQuery) {
  return `SELECT 'installs', toString(toDate(timestamp)) AS day, count(DISTINCT distinct_id) FROM events WHERE event IN (${USAGE_EVENTS}) AND ${dayRange(range)} GROUP BY day ORDER BY day LIMIT ${MAX_ROWS}`
}

/**
 * Installs that used the app in all, then documents, exports, and AI replies by kind, campaign
 * events by campaign and placement (IDs and placements have no spaces), and donation page
 * openings: a few dozen rows, well inside PostHog's default limit.
 */
function usageQuery(range: MetricsQuery) {
  const inRange = dayRange(range)
  const counted = (event: string, property: string) =>
    `SELECT '${event}', toString(properties.${property}), count() FROM events WHERE event = '${event}' AND ${inRange} GROUP BY properties.${property}`
  return [
    `SELECT 'unique', '', count(DISTINCT distinct_id) FROM events WHERE event IN (${USAGE_EVENTS}) AND ${inRange}`,
    counted('document_opened', 'format'),
    counted('document_exported', 'format'),
    counted('ai_reply_finished', 'provider'),
    ...CAMPAIGN_EVENTS.map(
      (event) =>
        `SELECT '${event}', concat(toString(properties.campaign), ' ', toString(properties.placement)) AS shown_in, count() FROM events WHERE event = '${event}' AND ${inRange} GROUP BY shown_in`
    ),
    counted('donate_clicked', 'source')
  ].join('\nUNION ALL ')
}

/**
 * For installs first seen on a finished day of the range, how many used the app again each day
 * after, up to `watchedUntil`, the last finished day: a cohort keeps being watched after the
 * range ends, so a short range still learns its week, and today, still being counted, never
 * reads as a day nobody came back.
 */
function retentionQuery(cohorts: MetricsQuery, watchedUntil: string) {
  return `SELECT toString(f.first_day), dateDiff('day', f.first_day, toDate(e.timestamp)) AS n, count(DISTINCT e.distinct_id)
FROM events e
INNER JOIN (SELECT distinct_id, min(toDate(timestamp)) AS first_day FROM events WHERE event = 'app_opened' GROUP BY distinct_id) AS f ON e.distinct_id = f.distinct_id
WHERE e.event IN (${USAGE_EVENTS}) AND ${dayRange(cohorts, 'f.first_day')} AND ${dayRange({ start: cohorts.start, end: watchedUntil }, 'toDate(e.timestamp)')}
GROUP BY f.first_day, n
LIMIT ${MAX_ROWS}`
}

const ranked = (rows: [string, string, number][]): RankedCount[] =>
  orderBy(
    rows.map(([, name, value]) => ({ name: name || 'unknown', value })),
    ['value'],
    ['desc']
  )

const placementSchema = v.picklist(CAMPAIGN_PLACEMENTS)
const donationSourceSchema = v.picklist(DONATION_SOURCES)

/** Shown, put off, and followed per campaign and placement, the most shown first. */
function campaignCounts(rowsOf: (kind: string) => [string, string, number][]) {
  const rows = CAMPAIGN_EVENTS.flatMap((event) =>
    rowsOf(event).map(([, shownIn, value]) => ({ event, shownIn, value }))
  )
  const campaigns = Object.entries(groupBy(rows, (row) => row.shownIn)).flatMap(
    ([shownIn, counts]) => {
      const [campaign = '', placement] = shownIn.split(' ')
      const parsed = v.safeParse(placementSchema, placement)
      if (!parsed.success) return []
      const count = (event: string) => counts.find((row) => row.event === event)?.value ?? 0
      return [
        {
          campaign,
          placement: parsed.output,
          shown: count('campaign_shown'),
          dismissed: count('campaign_dismissed'),
          acted: count('campaign_acted')
        }
      ]
    }
  )
  return orderBy(campaigns, ['shown'], ['desc'])
}

/**
 * Runs one HogQL query over PostHog's query API with a personal key that can only read queries,
 * and checks each row against `row`. The project runs at most three queries at once, so callers
 * run theirs one after the other.
 */
export async function queryPostHog<T extends v.GenericSchema>(
  env: FeedbackBindings,
  services: FeedbackServices,
  sql: string,
  row: T,
  /** Constants the query names as `{placeholder}`, which PostHog binds rather than splices in. */
  values?: Record<string, string | number>
): Promise<v.InferOutput<T>[]> {
  return (await postQuery(env, services, sql, row, values)).rows
}

async function postQuery<T extends v.GenericSchema>(
  env: FeedbackBindings,
  services: FeedbackServices,
  sql: string,
  row: T,
  values?: Record<string, string | number>
): Promise<{ rows: v.InferOutput<T>[]; hasMore: boolean }> {
  const response = await services.fetch(
    `${env.POSTHOG_APP_HOST}/api/projects/${env.POSTHOG_PROJECT_ID}/query/`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.POSTHOG_PERSONAL_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        query: { kind: 'HogQLQuery', query: sql, ...(values && { values }) }
      }),
      signal: AbortSignal.timeout(QUERY_TIMEOUT_MS)
    }
  )
  if (!response.ok) {
    // PostHog says why it refused a query in `detail`, such as a HogQL syntax error.
    const failure = v.safeParse(
      v.pipe(v.string(), v.parseJson(), v.object({ detail: v.string() })),
      await response.text()
    )
    const detail = failure.success ? `: ${failure.output.detail.slice(0, 300)}` : ''
    throw new Error(`PostHog answered ${response.status}${detail}`)
  }
  const schema = v.pipe(
    v.string(),
    v.parseJson(),
    v.object({ results: v.array(row), hasMore: v.optional(v.nullable(v.boolean())) })
  )
  const parsed = v.safeParse(schema, await response.text())
  if (!parsed.success) throw new Error('PostHog sent an unexpected answer')
  return { rows: parsed.output.results, hasMore: parsed.output.hasMore === true }
}

/**
 * Runs one HogQL query whose every row counts, such as daily totals that read a missing row as
 * zero; an answer PostHog cut short fails rather than reading as zeros. PostHog reports `hasMore`
 * only for queries without a limit of their own, so an answer that fills `MAX_ROWS` counts as
 * cut short too.
 */
async function queryAllPostHog<T extends v.GenericSchema>(
  env: FeedbackBindings,
  services: FeedbackServices,
  sql: string,
  row: T
): Promise<v.InferOutput<T>[]> {
  const { rows, hasMore } = await postQuery(env, services, sql, row)
  if (hasMore || rows.length >= MAX_ROWS) throw new Error('PostHog cut the answer short')
  return rows
}

/**
 * Installs, retention, and usage by kind for the range, from PostHog; the queries run one after
 * the other. Retention starts from the range's finished days, and is left out when the
 * range has none.
 */
export async function fetchUsage(
  env: FeedbackBindings,
  services: FeedbackServices,
  range: MetricsQuery,
  /** The last finished UTC day, the day before today. */
  lastFinished: CalendarDate
): Promise<MetricsUsage> {
  const usage = [
    ...(await queryAllPostHog(env, services, usageQuery(range), usageRowSchema)),
    ...(await queryAllPostHog(env, services, dailyQuery(range), usageRowSchema))
  ]
  const cohortEnd = minDate(parseDate(range.end), lastFinished)
  const retention =
    cohortEnd.compare(parseDate(range.start)) >= 0
      ? await queryAllPostHog(
          env,
          services,
          retentionQuery(
            { start: range.start, end: cohortEnd.toString() },
            lastFinished.toString()
          ),
          retentionRowSchema
        )
      : []
  // A kind with no events has no rows at all, so rows are picked by kind rather than looked up.
  const rowsOf = (kind: string) => usage.filter(([rowKind]) => rowKind === kind)
  const cohorts = Object.entries(groupBy(retention, ([cohort]) => cohort))
  return {
    installs: rowsOf('unique').at(0)?.[2] ?? 0,
    daily: orderBy(
      rowsOf('installs').map(([, day, installs]) => ({ day, installs })),
      ['day'],
      ['asc']
    ),
    retention: cohorts
      .toSorted(([a], [b]) => compareCodeUnits(a, b))
      .map(([cohort, rows]) => {
        const counts = new Map(rows.map(([, day, installs]) => [day, installs]))
        // Every day the cohort has been watched, so a day nobody came back reads as a zero.
        const watched = lastFinished.compare(parseDate(cohort))
        return {
          cohort,
          values: Array.from({ length: watched + 1 }, (_, day) => counts.get(day) ?? 0)
        }
      }),
    documents: ranked(rowsOf('document_opened')),
    exports: ranked(rowsOf('document_exported')),
    aiProviders: ranked(rowsOf('ai_reply_finished')),
    campaigns: campaignCounts(rowsOf),
    donations: orderBy(
      rowsOf('donate_clicked').flatMap(([, source, clicks]) => {
        const parsed = v.safeParse(donationSourceSchema, source)
        return parsed.success ? [{ source: parsed.output, clicks }] : []
      }),
      ['clicks'],
      ['desc']
    )
  }
}
