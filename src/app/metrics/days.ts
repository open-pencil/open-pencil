import { type CalendarDate, today } from '@internationalized/date'

/** The dashboard counts in UTC days, as the feedback Worker records them. */
export const METRICS_TIME_ZONE = 'UTC'

export const utcToday = (): CalendarDate => today(METRICS_TIME_ZONE)
