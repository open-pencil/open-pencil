import { textContent } from 'comark/utils'

import { linkElements } from '@/app/shell/markdown/links'

import { parseReferenceURL } from './link'

/** The inline component a reference in a reply renders as; the chat's renderer registers it. */
export const CHAT_REFERENCE = 'chat-reference'

/** Turns each reference link of a reply into the `chat-reference` element. */
export const referencePlugin = () =>
  linkElements('chat-references', (href, link) => {
    const reference = parseReferenceURL(href)
    if (!reference) return null
    const [, , ...children] = link
    const { kind, id } = reference
    return [CHAT_REFERENCE, { kind, target: id, label: textContent(link) }, ...children]
  })
