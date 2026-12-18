import { isToolUIPart, type UIMessage } from 'ai'
import { isPlainObject, mapValues } from 'es-toolkit'
import { toRaw } from 'vue'

import {
  attachmentsForMessage,
  setMessageAttachments
} from '@/app/ai/attachment/presentation/store'
import { visibleMessageText, setVisibleMessageText } from '@/app/ai/chat/presentation'
import { withReferenceLabels } from '@/app/ai/chat/references/link'
import { settleMessage } from '@/app/ai/reply/settle'
import { readToolChange, setToolChange } from '@/app/ai/tools/changes/store'

import type { ConversationMessage } from './types'

/**
 * `value` without Vue's reactive proxies at any level, which `structuredClone` cannot copy. Chat's
 * own updates, such as an answered tool call, copy parts out of its reactive messages and so
 * leave proxies deep inside.
 */
function rawDeep<T>(value: T): T {
  const raw = toRaw(value)
  if (Array.isArray(raw)) return raw.map(rawDeep) as T
  if (isPlainObject(raw)) return mapValues(raw, rawDeep)
  return raw
}

/** `messages` as plain data, which the model's request copies, as it cannot copy a proxy. */
export function plainMessages(messages: readonly UIMessage[]): UIMessage[] {
  return messages.map(rawDeep)
}

export function snapshotMessages(messages: UIMessage[]): ConversationMessage[] {
  return messages.map((message) => {
    const text = message.parts
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('')
    return {
      message: structuredClone(rawDeep(message)),
      displayText: visibleMessageText(message.id, text),
      attachments: attachmentsForMessage(message.id).value.map((attachment) =>
        structuredClone(toRaw(attachment))
      ),
      toolChanges: message.parts.flatMap((part) => {
        const change = isToolUIPart(part) ? readToolChange(part.toolCallId) : null
        return change ? [structuredClone(toRaw(change))] : []
      })
    }
  })
}

export function restoreMessages(messages: ConversationMessage[]): UIMessage[] {
  for (const row of messages) {
    if (row.displayText !== undefined) setVisibleMessageText(row.message.id, row.displayText)
    setMessageAttachments(row.message.id, row.attachments)
    for (const change of row.toolChanges ?? []) setToolChange(change)
  }
  // Nothing runs in a reopened conversation; a reply saved mid-way no longer reads as running.
  return messages.map((row) => settleMessage(structuredClone(row.message), { stopped: false }))
}

export function fallbackTitle(messages: UIMessage[]): string {
  const first = messages.find((message) => message.role === 'user')
  if (!first) return ''
  const text = first.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join(' ')
  return withReferenceLabels(visibleMessageText(first.id, text))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}
