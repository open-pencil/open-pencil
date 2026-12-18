import { expect, test } from 'bun:test'

import type { DynamicToolUIPart, UIMessage } from 'ai'
import { ref, shallowRef } from 'vue'

import { expectDefined } from '@open-pencil/test-support/assert'

import { undoOf } from '@/app/ai/chat/metadata'
import type { ChatInstance } from '@/app/ai/chat/submission/types'
import { revertTurn, turnEdits } from '@/app/ai/reply/turns'
import { createAITools, endRun, startRun } from '@/app/ai/tools'

import { toolCall, useTurnTestEditor } from '#tests/helpers/ai/turns'

const editor = useTurnTestEditor()
const { width } = editor

function waitingCall(approvalId: string): DynamicToolUIPart {
  return {
    type: 'dynamic-tool',
    toolName: 'mcp__linear__search',
    toolCallId: `call-${approvalId}`,
    state: 'approval-requested',
    input: { query: { text: 'bug' } },
    approval: { id: approvalId }
  }
}

/**
 * A chat whose reply resizes `nodeId`, then waits for the person to allow outside tool calls, one
 * per approval. Like `@ai-sdk/vue`'s Chat, it keeps its messages in a deep `ref` and answers a
 * call by copying the reply's parts out of it. Sending with no message goes on with the same
 * reply, as Chat does after approvals, in a run of its own that resizes the node again.
 */
function approvalChat(nodeId: string, approvals = ['approval']) {
  const tools = createAITools(editor.store)
  const resize = async (width: number, id: string) => {
    startRun(editor.store, 10)
    await tools.update_node.execute?.({ id: nodeId, width, height: 60 }, toolCall(id))
  }
  const messages = ref<UIMessage[]>([])
  const chat = {
    status: 'ready' as const,
    /** How many times the reply went on. */
    continued: 0,
    get messages(): UIMessage[] {
      return messages.value
    },
    set messages(value: UIMessage[]) {
      messages.value = value
    },
    async sendMessage(message?: { messageId?: string; text?: string }) {
      if (!message) {
        chat.continued++
        await resize(300, 'after')
        const [reply, ...rest] = chat.messages.toReversed()
        if (!reply) return
        chat.messages = [
          ...rest.toReversed(),
          { ...reply, parts: [...reply.parts, { type: 'text', text: 'Done' }] }
        ]
        return
      }
      chat.messages = [
        ...chat.messages,
        { id: 'request', role: 'user', parts: [{ type: 'text', text: message.text ?? '' }] }
      ]
      await resize(200, 'before')
      chat.messages = [
        ...chat.messages,
        { id: 'reply', role: 'assistant', parts: approvals.map(waitingCall) }
      ]
    },
    async addToolApprovalResponse({ id, approved }: { id: string; approved: boolean }) {
      const index = chat.messages.findIndex((message) =>
        message.parts.some((part) => 'approval' in part && part.approval?.id === id)
      )
      const message = chat.messages[index]
      if (!message) return
      messages.value[index] = {
        ...message,
        parts: message.parts.map((part) =>
          'approval' in part && part.approval?.id === id && part.state === 'approval-requested'
            ? { ...part, state: 'approval-responded' as const, approval: { id, approved } }
            : part
        )
      }
    },
    regenerate: async () => undefined,
    stop: async () => undefined
  }
  return chat
}

/** A reopened conversation waiting on `approvals`, whose chat is made only once something asks. */
async function reopened(approvals?: string[], save?: () => Promise<void>) {
  const card = editor.newCard()
  const chat = approvalChat(card.id, approvals)
  await chat.sendMessage({ text: 'Find it' })
  endRun(editor.store)
  const made = Promise.withResolvers<ChatInstance | null>()
  const current = shallowRef<ChatInstance | null>(null)
  const actions = editor.submission(chat, () => made.promise, current, save)
  return { card, chat, actions, current, make: () => made.resolve(chat) }
}

const answered = (chat: ChatInstance) =>
  chat.messages.flatMap((message) =>
    message.parts.flatMap((part) => ('approval' in part && part.approval ? [part.approval] : []))
  )

test('edits made after the person allows a tool call belong to the same reply', async () => {
  const card = editor.newCard()
  const chat = approvalChat(card.id)
  const actions = editor.submission(chat)
  await actions.submit({ modelText: 'Find it', displayText: 'Find it', images: [], nodes: [] })
  expect(turnEdits('reply')?.count).toBe(1)

  // The history is saved after the answer, from messages Chat keeps reactive.
  await actions.answer('approval', true)
  expect(width(card.id)).toBe(300)
  expect(turnEdits('reply')?.count).toBe(2)
  const reply = expectDefined(chat.messages.at(-1))
  expect(undoOf(reply)?.edits.map((edit) => edit.toolCallId)).toEqual(['before', 'after'])

  expect(revertTurn('reply')).toBe(true)
  expect(width(card.id)).toBe(100)
})

test('answering a reopened conversation’s waiting call makes its chat and goes on', async () => {
  const { card, chat, actions, current, make } = await reopened()
  const answer = actions.answer('approval', true)
  make()
  await answer
  expect(current.value).toBe(chat)
  expect(width(card.id)).toBe(300)
})

test('answers to two waiting calls, given while the chat is made, both count', async () => {
  const { card, chat, actions, make } = await reopened(['first', 'second'])
  const answers = [actions.answer('first', true), actions.answer('second', false)]
  make()
  await Promise.all(answers)
  expect(answered(chat)).toEqual([
    { id: 'first', approved: true },
    { id: 'second', approved: false }
  ])
  expect(chat.continued).toBe(1)
  expect(width(card.id)).toBe(300)
})

test('an answer whose save fails leaves later answers to go through', async () => {
  const { card, chat, actions, make } = await reopened(['first', 'second'])
  // Something that cannot be saved, so every save of the conversation throws at once.
  const [request, ...rest] = chat.messages
  chat.messages = [{ ...expectDefined(request), metadata: { unsaved: () => undefined } }, ...rest]
  make()
  await actions.answer('first', true).catch(() => undefined)
  await actions.answer('second', true).catch(() => undefined)
  expect(answered(chat)).toEqual([
    { id: 'first', approved: true },
    { id: 'second', approved: true }
  ])
  expect(width(card.id)).toBe(300)
})

test('shows answers as on their way until each is done', async () => {
  const { actions, make } = await reopened()
  const answer = actions.answer('approval', true)
  expect(actions.answering.value).toBe(true)
  make()
  await answer
  expect(actions.answering.value).toBe(false)
})

test('an answer is done once the reply went on, while the conversation still saves', async () => {
  const saving = Promise.withResolvers<undefined>()
  const saved = Promise.withResolvers<undefined>()
  const { chat, actions, make } = await reopened(undefined, () => {
    saving.resolve(undefined)
    return saved.promise
  })
  const answer = actions.answer('approval', true)
  make()
  await saving.promise
  // A message sent now is free to compact the conversation first.
  expect(chat.continued).toBe(1)
  expect(actions.answering.value).toBe(false)
  saved.resolve(undefined)
  await answer
})

test('a newer operation drops answers not given yet', async () => {
  const { card, chat, actions, make } = await reopened()
  const answer = actions.answer('approval', true)
  actions.cancel()
  make()
  await answer
  expect(answered(chat)).toEqual([{ id: 'approval' }])
  expect(width(card.id)).toBe(200)
})

test('an answer for a call the conversation has moved past is not sent', async () => {
  const card = editor.newCard()
  const chat = approvalChat(card.id)
  await chat.sendMessage({ text: 'Find it' })
  endRun(editor.store)
  chat.messages = [
    ...chat.messages,
    { id: 'later', role: 'user', parts: [{ type: 'text', text: 'Never mind' }] }
  ]
  const actions = editor.submission(chat)

  await actions.answer('approval', true)
  expect(width(card.id)).toBe(200)
})

test('an edit undone while a call waits stays undone once the reply goes on', async () => {
  const card = editor.newCard()
  const chat = approvalChat(card.id)
  const actions = editor.submission(chat)
  await actions.submit({ modelText: 'Find it', displayText: 'Find it', images: [], nodes: [] })
  editor.store.undoAction()

  // The reply's next edit drops the undone one from the history.
  await actions.answer('approval', true)
  expect(turnEdits('reply')).toMatchObject({ count: 2, undone: 1, revertable: true })
  expect(undoOf(expectDefined(chat.messages.at(-1)))?.undone).toEqual(['before'])
  expect(revertTurn('reply')).toBe(true)
  expect(width(card.id)).toBe(100)
})
