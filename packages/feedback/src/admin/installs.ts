import { PING_STEP_STARTS, PING_STEPS } from '#feedback/contract'
import { eachDay } from '#feedback/days'
import type { FeedbackDatabase } from '#feedback/db'
import { type CalendarDate, parseDate } from '@internationalized/date'
import { groupBy, mapValues, omit, sumBy } from 'es-toolkit'
import type { Kysely } from 'kysely'

/** A day's pings for one app and step, with those that entered the step counted apart. */
export interface StepCount {
  day: string
  app: string
  step: string
  entered: number
  count: number
}

/** A day's pings from versions that send a step, by what the counting laws allow them to be. */
export interface InstallDay {
  day: string
  /** Pings from an install's first day with a ping. */
  new: number
  /** Pings from an install's later days that the steps before can account for. */
  returning: number
  /** Pings the steps before cannot account for: more than ever reached the step, or ever could. */
  replayed: number
}

/** A day as counted, with the installs the laws allow to have entered each step that day. */
interface CountedDay extends InstallDay {
  /** Entries per step in `PING_STEPS` order, replays past the bounds left out. */
  entered: number[]
}

/** How many days with a ping an install spends in each step, in `PING_STEPS` order. */
const WIDTHS = PING_STEP_STARTS.map(
  (start, index) => (PING_STEP_STARTS[index + 1] ?? Number.POSITIVE_INFINITY) - start
)
const STEP_INDEX = new Map<string, number>(PING_STEPS.map((step, index) => [step, index]))

/**
 * One app's days, oldest first, without identifying a single install. Every install passes
 * through the steps in order, one day with a ping at a time, so three laws bound what the pings
 * of a step can be:
 *
 * - Installs entering a step by day `t` are at most those that entered it by day `t − 1` plus the
 *   day's entries, and at most those that entered the step before by day `t − w`, where `w` is
 *   that step's width: an install spends `w` days with a ping there first. Applied step by step,
 *   the bound only ever counts installs the first step saw arrive, on days they could arrive.
 * - On any day, a step's pings are at most the installs that ever entered it: one ping a day each.
 * - Over all days, a step's pings are at most its width times the installs that entered it.
 *
 * A copy of a saved state replays the same step on every launch, so it soon exceeds what the step
 * before supplied; what exceeds a bound is `replayed`. Every bound holds for real installs, so the
 * returning count summed up to any day never drops below theirs. A single day can: pings carry no
 * identity, so copies that spend a step's budget first leave none for the installs they copied.
 * New installs have nothing before them to check.
 */
function countApp(rows: StepCount[], days: string[]): CountedDay[] {
  const steps = PING_STEPS.length
  const byDay = groupBy(rows, (row) => row.day)
  const allowed: number[][] = []
  const used = PING_STEPS.map(() => 0)
  return days.map((day, index) => {
    const pings = PING_STEPS.map(() => 0)
    const entered = PING_STEPS.map(() => 0)
    for (const row of byDay[day] ?? []) {
      const step = STEP_INDEX.get(row.step)
      if (step === undefined) continue
      pings[step] += row.count
      if (row.entered) entered[step] += row.count
    }
    const bound = entered.map((count, step) => {
      const entries = (allowed[index - 1]?.[step] ?? 0) + count
      if (step === 0) return entries
      const before = allowed[index - WIDTHS[step - 1]]?.[step - 1] ?? 0
      return Math.min(entries, before)
    })
    const previous = index > 0 ? allowed.at(index - 1) : undefined
    allowed.push(bound)
    let returning = 0
    let replayed = 0
    for (let step = 1; step < steps; step++) {
      // The last step never ends, so only the daily bound applies to it.
      const budget = Number.isFinite(WIDTHS[step])
        ? WIDTHS[step] * bound[step] - used[step]
        : Number.POSITIVE_INFINITY
      const counted = Math.max(0, Math.min(pings[step], bound[step], budget))
      used[step] += counted
      returning += counted
      replayed += pings[step] - counted
    }
    return {
      day,
      new: pings[0],
      returning,
      replayed,
      entered: bound.map((count, step) => count - (previous?.[step] ?? 0))
    }
  })
}

/** Every day from the first step count through `end`, for each app on its own. */
export function countInstallsByApp(
  rows: StepCount[],
  end: CalendarDate
): Record<string, CountedDay[]> {
  const first = rows.map((row) => row.day).toSorted()[0]
  if (!first) return {}
  const days = eachDay(parseDate(first), end).map(String)
  return mapValues(
    groupBy(rows, (row) => row.app),
    (appRows) => countApp(appRows, days)
  )
}

/** Every day from the first step count through `end`, for desktop and web together. */
export function countInstalls(rows: StepCount[], end: CalendarDate): InstallDay[] {
  const perApp = Object.values(countInstallsByApp(rows, end))
  const days = perApp[0]?.map((day) => day.day) ?? []
  return days.map((day, index) => {
    const onDay = perApp.map((app) => app[index])
    return {
      day,
      new: sumBy(onDay, (app) => app.new),
      returning: sumBy(onDay, (app) => app.returning),
      replayed: sumBy(onDay, (app) => app.replayed)
    }
  })
}

const NO_INSTALLS = { new: 0, returning: 0, replayed: 0 }

/**
 * The range's days as the counting laws allow them, from every step count up to its end, for
 * each app and for both together, and each app's entries into every step from the first step
 * count through the end: how many installs have reached their first, second, third, fifth day
 * with a ping, and so on. Entries are counted from the start rather than over the range, as an
 * install that enters a step entered every step before it then too, so no step ever holds more
 * than the one before.
 */
export async function installs(
  db: Kysely<FeedbackDatabase>,
  end: CalendarDate,
  days: string[]
): Promise<{
  total: InstallDay[]
  byApp: Record<string, InstallDay[]>
  entries: { since: string | null; apps: { app: string; entered: number[] }[] }
}> {
  // The bounds build up from the first day with steps, so the whole history up to the end counts.
  const rows = await db
    .selectFrom('pingSteps')
    .selectAll()
    .where('day', '<=', end.toString())
    .execute()
  const inRange = (counted: InstallDay[]) => {
    const byDay = new Map(counted.map((day) => [day.day, day]))
    return days.map((day) => byDay.get(day) ?? { day, ...NO_INSTALLS })
  }
  const byApp = countInstallsByApp(rows, end)
  return {
    total: inRange(countInstalls(rows, end)),
    byApp: mapValues(byApp, (counted) => inRange(counted.map((day) => omit(day, ['entered'])))),
    entries: {
      since: rows.map((row) => row.day).toSorted()[0] ?? null,
      apps: Object.entries(byApp).map(([app, counted]) => ({
        app,
        entered: PING_STEPS.map((_, step) => sumBy(counted, (day) => day.entered[step] ?? 0))
      }))
    }
  }
}
