/** Punctuation that touches a chip; a few marks, so the group always fits a narrow message. */
const TRAILING = /[\p{P}\p{S}]{1,3}$/u
const LEADING = /^[\p{P}\p{S}]{1,3}/u

/** The text before a chip, and the marks at its end that stay on the chip's line. */
export function splitBefore(text: string): { rest: string; marks: string } {
  const marks = TRAILING.exec(text)?.[0] ?? ''
  return { rest: text.slice(0, text.length - marks.length), marks }
}

/** The text after a chip, and the marks at its start that stay on the chip's line. */
export function splitAfter(text: string): { rest: string; marks: string } {
  const marks = LEADING.exec(text)?.[0] ?? ''
  return { rest: text.slice(marks.length), marks }
}
