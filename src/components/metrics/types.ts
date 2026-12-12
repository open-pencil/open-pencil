import type { MetricsSnapshot } from '@open-pencil/feedback/contract'

/** The rows the dashboard's charts and lists take, named after the API's own shape. */
export type DailyActiveDay = MetricsSnapshot['dailyActive'][number]
export type DailyVisits = MetricsSnapshot['visits'][number]
export type DailyVersions = MetricsSnapshot['versions']['daily'][number]
export type DailyTraffic = MetricsSnapshot['github']['traffic'][number]
export type DailyInstalls = MetricsSnapshot['installs'][number]
export type DailyIssues = MetricsSnapshot['github']['activity']['issues'][number]
export type DailyPulls = MetricsSnapshot['github']['activity']['pulls'][number]
export type PingNetwork = MetricsSnapshot['networks']['top'][number]
export type StepEntries = MetricsSnapshot['stepEntries'][number]
export type PlatformCount = MetricsSnapshot['platforms'][number]
export type Release = MetricsSnapshot['releases'][number]
export type DailyContributors = MetricsSnapshot['github']['activity']['contributors'][number]
export type DailyCloud = NonNullable<MetricsSnapshot['cloud']>['days'][number]
export type DailySharing = MetricsSnapshot['sharing'][number]
export type DailyNpm = MetricsSnapshot['npm']['daily'][number]
export type CampaignCount = NonNullable<MetricsSnapshot['usage']>['campaigns'][number]

/** One day of a tile's trend; `null` is a day with nothing recorded, drawn as a gap. */
export interface TrendDay {
  day: string
  value: number | null
}
