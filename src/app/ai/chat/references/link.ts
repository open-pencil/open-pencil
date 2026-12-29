/**
 * References to things in OpenPencil, written in chat text as Markdown links with the
 * `openpencil:` scheme: `[Hero](openpencil://node/12:34)`. People insert them from the
 * composer and the model cites what it touched with them; the chat shows them as chips. A
 * command chosen from `/` is one too, named by the command (`./command.ts`).
 */
import { commonmarkLanguage } from '@codemirror/lang-markdown'

export type ChatReferenceKind = 'node' | 'page' | 'skill' | 'command'

export interface ChatReference {
  kind: ChatReferenceKind
  /** A node or page ID, a skill's name, or a command's name without its `/`. */
  id: string
  /** The name when the reference was written, shown when the target is gone. */
  label: string
}

export interface ChatReferenceMatch {
  reference: ChatReference
  start: number
  end: number
}

const SCHEME = 'openpencil://'
const KINDS: ReadonlySet<string> = new Set<ChatReferenceKind>(['node', 'page', 'skill', 'command'])

function isKind(kind: string): kind is ChatReferenceKind {
  return KINDS.has(kind)
}

/**
 * The characters a label escapes so that Markdown reads it as the name it is, both here and when
 * a reply renders (`plugin.ts`). CommonMark lets a backslash stand before any ASCII punctuation,
 * but inside link text only these change what is read: the backslash itself, the link's own
 * brackets, a backtick (a code span outranks the link), `<` (autolinks and raw HTML outrank it
 * too), `&` (entities), `*`, `_`, and `~` (emphasis and GFM strikethrough), and `|`, which ends a
 * GFM table cell even inside a link. The rest, such as `-`, `/`, `#`, `!`, or `(`, means something
 * only at the start of a line, before a bracket, or in the address, so names like `Card-2` or
 * `icon/close` stay as they are
 * (`tests/app/ai/chat/references/link.test.ts` tries every ASCII punctuation character).
 */
const LABEL_SYNTAX = /[\\[\]`<&*_~|]/g

function escapeLabel(label: string): string {
  return label.replace(LABEL_SYNTAX, '\\$&').replace(/\s+/g, ' ')
}

function decodeID(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

/** A reference from its parts as text carries them, or null for a kind the chat does not know. */
export function chatReference(kind: string, id: string, label: string): ChatReference | null {
  return isKind(kind) && id ? { kind, id, label } : null
}

export function referenceURL({ kind, id }: Pick<ChatReference, 'kind' | 'id'>): string {
  return `${SCHEME}${kind}/${encodeURIComponent(id)}`
}

export function referenceLink(reference: ChatReference): string {
  return `[${escapeLabel(reference.label)}](${referenceURL(reference)})`
}

/** The reference a link's URL names, or null when it names none. */
export function parseReferenceURL(url: string): Pick<ChatReference, 'kind' | 'id'> | null {
  if (!url.startsWith(SCHEME)) return null
  const [kind = '', encoded = '', ...rest] = url.slice(SCHEME.length).split('/')
  const id = rest.length === 0 ? decodeID(encoded) : null
  return isKind(kind) && id ? { kind, id } : null
}

type MarkdownNode = ReturnType<typeof commonmarkLanguage.parser.parse>['topNode']

/** A link's text as written, each backslash escape read as the character it stands for. */
function linkText(text: string, link: MarkdownNode, from: number, to: number): string {
  let label = ''
  let at = from
  link.cursor().iterate((node) => {
    if (node.name !== 'Escape' || node.from < from || node.to > to) return
    label += text.slice(at, node.from) + text.slice(node.from + 1, node.to)
    at = node.to
  })
  return label + text.slice(at, to)
}

function referenceMatch(text: string, link: MarkdownNode): ChatReferenceMatch | null {
  const marks = link.getChildren('LinkMark')
  const open = marks.at(0)
  const close = marks.at(1)
  const address = link.getChild('URL')
  if (!open || !close || !address) return null
  const url = text.slice(address.from, address.to)
  const target = parseReferenceURL(url.startsWith('<') ? url.slice(1, -1) : url)
  if (!target) return null
  return {
    reference: { ...target, label: linkText(text, link, open.to, close.from) },
    start: link.from,
    end: link.to
  }
}

/** Every reference link in the text, in order, as CommonMark reads the text. */
export function findReferences(text: string): ChatReferenceMatch[] {
  const matches: ChatReferenceMatch[] = []
  commonmarkLanguage.parser.parse(text).iterate({
    enter(node) {
      if (node.name !== 'Link') return true
      const match = referenceMatch(text, node.node)
      if (match) matches.push(match)
      return false
    }
  })
  return matches
}

/** The text with each reference reduced to its label, for places that show plain text. */
export function withReferenceLabels(text: string): string {
  let result = ''
  let at = 0
  for (const { reference, start, end } of findReferences(text)) {
    result += text.slice(at, start) + reference.label
    at = end
  }
  return result + text.slice(at)
}
