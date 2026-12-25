import { defineComponentUI } from '@/components/ui/theming'
import rangeCalendarTheme from '@/theme/date/range-calendar'

export const useRangeCalendarUI = defineComponentUI('rangeCalendar', rangeCalendarTheme)

/** A span of whole days, both ends included, as ISO dates (`2026-10-19`). */
export interface DayRange {
  start: string
  end: string
}
