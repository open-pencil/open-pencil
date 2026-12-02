import { parseMarkdown } from 'comark'
import { renderMarkdown } from 'comark/render'
import { visit } from 'comark/utils'
import { uniq } from 'es-toolkit'

import type { CommentPerson } from '@open-pencil/cloud/contract'
import { isMarkdownElement, markdownAttribute } from '@open-pencil/core/text'

/**
 * Mentions in comment text, written as Markdown links to the person's account, as chat writes
 * its references (`@/app/ai/chat/references/link.ts`): `[@Ana](openpencil://person/<account>)`.
 * The composer shows `@Ana` while it is written, keeps where each one picked stands as the text
 * changes, and turns exactly those into links on send; links are read and written with Comark.
 */

/** Someone a comment may name: a person the document's server lists for it. */
export type MentionPerson = CommentPerson

const PERSON = 'openpencil://person/'
/** What an account ID may hold, so it stands in a URL as it is. */
const ACCOUNT_ID = /^[\w-]+$/

/** The account a link names, or null for any other link. */
export function mentionedAccount(url: string): string | null {
  if (!url.startsWith(PERSON)) return null
  const id = url.slice(PERSON.length)
  return ACCOUNT_ID.test(id) ? id : null
}

/** The Markdown link naming `person`, escaped as Markdown writes a link. */
export async function mentionLink(person: MentionPerson): Promise<string> {
  const link = ['a', { href: `${PERSON}${person.id}` }, `@${person.name}`] as const
  return (await renderMarkdown({ frontmatter: {}, meta: {}, nodes: [[...link]] })).trim()
}

/** The accounts the text names, each once, in order. */
export async function mentionedAccounts(text: string): Promise<string[]> {
  const ids: string[] = []
  visit(
    await parseMarkdown(text),
    (node) => isMarkdownElement(node) && node[0] === 'a',
    (node) => {
      const href = isMarkdownElement(node) ? markdownAttribute(node, 'href') : undefined
      const id = href ? mentionedAccount(href) : null
      if (id) ids.push(id)
      return undefined
    }
  )
  return uniq(ids)
}

/** A mention picked while writing: where its `@Name` is in the text, and whom it names. */
export type PickedMention = { start: number; end: number; person: MentionPerson }

/**
 * The picked mentions after the text changed from `previous` to `next`: those before or after the
 * edit move with the text around them, and one the edit touched is no longer a mention.
 */
export function shiftMentions(
  previous: string,
  next: string,
  picked: readonly PickedMention[]
): PickedMention[] {
  let prefix = 0
  const shorter = Math.min(previous.length, next.length)
  while (prefix < shorter && previous[prefix] === next[prefix]) prefix++
  let suffix = 0
  while (
    suffix < shorter - prefix &&
    previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix++
  }
  const editEnd = previous.length - suffix
  const delta = next.length - previous.length
  return picked.flatMap((mention) => {
    if (mention.end <= prefix) return [mention]
    if (mention.start >= editEnd) {
      return [{ ...mention, start: mention.start + delta, end: mention.end + delta }]
    }
    return []
  })
}

/** The text as it is sent: each picked `@Name` replaced by the link to the person picked. */
export async function linkMentions(
  text: string,
  picked: readonly PickedMention[]
): Promise<string> {
  let result = text
  for (const { start, end, person } of picked.toSorted((a, b) => b.start - a.start)) {
    if (text.slice(start, end) !== `@${person.name}`) continue
    result = result.slice(0, start) + (await mentionLink(person)) + result.slice(end)
  }
  return result
}

/**
 * Text with `person` picked over the range `start`–`end`, and the mentions it then holds. A mention
 * the range overlaps gives way to the new one, so no two ever cover the same text.
 */
export function insertMention(
  text: string,
  range: { start: number; end: number },
  person: MentionPerson,
  picked: readonly PickedMention[]
): { text: string; picked: PickedMention[]; caret: number } {
  const { start, end } = range
  const name = `@${person.name}`
  const delta = name.length + 1 - (end - start)
  const kept = picked.flatMap((mention) => {
    if (mention.end <= start) return [mention]
    if (mention.start >= end) {
      return [{ ...mention, start: mention.start + delta, end: mention.end + delta }]
    }
    return []
  })
  return {
    text: `${text.slice(0, start)}${name} ${text.slice(end)}`,
    picked: [...kept, { start, end: start + name.length, person }],
    caret: start + name.length + 1
  }
}

/** The `@query` being typed right before the caret, if any. */
export function mentionQuery(text: string, caret: number): { query: string; start: number } | null {
  const match = /(?:^|[\s([])@([^\s@[\]()]*)$/.exec(text.slice(0, caret))
  if (!match) return null
  const [, query] = match
  return { query, start: caret - query.length - 1 }
}
