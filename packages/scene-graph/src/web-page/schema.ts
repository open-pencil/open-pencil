import * as v from 'valibot'

/** The longest page address a frame keeps, as browsers cap what they send. */
const MAX_WEB_PAGE_URL_LENGTH = 8_192

/** A window length a page was laid out at, in CSS pixels. */
const windowLengthSchema = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100_000))

export const webPageSchema = v.object({
  /** Where the page was read from: after any redirect, an `http:` or `https:` address. */
  url: v.pipe(
    v.string(),
    v.maxLength(MAX_WEB_PAGE_URL_LENGTH),
    v.check((url) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol))
  ),
  /** The browser window the page was laid out in. */
  viewport: v.object({ width: windowLengthSchema, height: windowLengthSchema })
})

/** The web page a frame shows, as importing it from its address laid it out. */
export type WebPage = v.InferOutput<typeof webPageSchema>
