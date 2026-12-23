import type { MessagesOf } from '#vue/i18n/use'

/**
 * What the interface calls a font axis: the registered axes and the ones icon fonts share, in the
 * person's language. Any other axis is the font's own, so it keeps the name the font gives it.
 */
export function fontAxisName(
  messages: MessagesOf<'panels/typography'>,
  tag: string,
  ownName: string
): string {
  switch (tag) {
    case 'wght':
      return messages.axisWeight
    case 'wdth':
      return messages.axisWidth
    case 'slnt':
      return messages.axisSlant
    case 'ital':
      return messages.axisItalic
    case 'opsz':
      return messages.axisOpticalSize
    case 'FILL':
      return messages.axisFill
    case 'GRAD':
      return messages.axisGrade
    default:
      return ownName
  }
}
