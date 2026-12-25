import { linkElements } from '@/app/shell/markdown/links'

import { mentionedAccount } from './links'

/** The inline component a mention renders as; the comment renderer registers it. */
export const COMMENT_MENTION = 'comment-mention'

/**
 * Turns each mention link of a comment into the `comment-mention` element, which keeps the link's
 * text and names the account.
 */
export const mentionPlugin = () =>
  linkElements('comment-mentions', (href, link) => {
    const account = mentionedAccount(href)
    if (!account) return null
    const [, , ...children] = link
    return [COMMENT_MENTION, { target: account }, ...children]
  })
