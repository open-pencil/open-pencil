import { expect, test } from 'bun:test'

import type { SessionConfigOption, SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'
import { watch } from 'vue'

import { ACP_AGENTS } from '@open-pencil/core/constants'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import type { AgentChoices } from '@/app/ai/agents/acp/options'
import { CODING_AGENT_PLAN_PROMPT } from '@/app/ai/chat/plan/mode'
import { SUBAGENT_PART, subagentTranscript } from '@/app/ai/chat/subagents'
import { systemPrompt } from '@/app/ai/chat/system-prompt'
import { restAgents, withSubagent } from '@/app/automation/agents'
import { diagnosticErrorDetails, diagnostics } from '@/app/diagnostics'
import { DEFAULT_APP_PREFERENCES, updatePromptPreferences } from '@/app/settings/preferences/store'

import {
  codex,
  fakeAgents,
  message,
  resuming,
  send,
  transport
} from '#tests/helpers/ai/acp-transport'
import { MODEL_OPTIONS } from '#tests/helpers/ai/fake-acp-agent'

test('a new session gets the instructions once and is reported once the agent answers', async () => {
  const agents = fakeAgents()
  const { transport: chat, sessions } = transport(agents)
  await send(chat, 'first')
  await send(chat, 'second', [message('user', 'first'), message('assistant', 'done')])
  expect(agents.created).toHaveLength(1)
  expect(agents.prompts[0]?.startsWith(systemPrompt())).toBe(true)
  expect(agents.prompts[0]?.endsWith('first')).toBe(true)
  expect(agents.prompts[1]).toBe('second')
  expect(sessions).toEqual(['session-1'])
  await chat.destroy()
})

test('a chat’s agent may run tools, and its session opens in the given folder', async () => {
  const agents = fakeAgents()
  const { transport: chat } = transport(agents, { cwd: '/agent-workspace' })
  await send(chat, 'first')
  expect(agents.refusals).toEqual([false])
  expect(agents.created[0]?.cwd).toBe('/agent-workspace')
  await chat.destroy()
})

test('an agent that defers MCP tools gets the server’s call_mcp_tool, others do not', async () => {
  const antigravity = expectDefined(
    ACP_AGENTS.find((agent) => agent.defersMCPTools),
    'an agent that defers MCP tools'
  )
  const agents = fakeAgents()
  const { transport: deferring } = transport(agents, { agentDef: antigravity })
  await send(deferring, 'first')
  await deferring.destroy()
  const { transport: plain } = transport(agents)
  await send(plain, 'first')
  await plain.destroy()
  expect(agents.defersTools).toEqual([true, false])
})

test('a saved session resumes without the instructions or the transcript', async () => {
  const agents = fakeAgents()
  const { transport: chat, sessions } = transport(agents, { resume: 'saved' })
  await send(chat, 'next', [message('user', 'earlier'), message('assistant', 'reply')])
  expect(agents.resumed.map((request) => request.sessionId)).toEqual(['saved'])
  expect(agents.created).toEqual([])
  expect(agents.prompts).toEqual(['next'])
  expect(sessions).toEqual([])
  await chat.destroy()
})

test('an agent that exits continues the same session when it starts again', async () => {
  const agents = fakeAgents()
  const { transport: chat } = transport(agents)
  await send(chat, 'first')
  agents.crash()
  await send(chat, 'second', [message('user', 'first'), message('assistant', 'done')])
  expect(agents.created).toHaveLength(1)
  expect(agents.resumed.map((request) => request.sessionId)).toEqual(['session-1'])
  expect(agents.prompts[1]).toBe('second')
  await chat.destroy()
})

test('a coding agent is told to put a plan it was given approval for on the canvas', async () => {
  const agents = fakeAgents()
  const { transport: chat } = transport(agents)
  await send(chat, 'first')
  expect(agents.prompts[0]).toContain(CODING_AGENT_PLAN_PROMPT)
  await chat.destroy()
})

test('a session started again after the agent exits gets the Design prompt the chat began with', async () => {
  const fresh = expectDefined(
    ACP_AGENTS.find((agent) => !agent.resumesSessions),
    'an agent that does not resume sessions'
  )
  const agents = fakeAgents()
  updatePromptPreferences({ design: { text: 'Use 8px spacing.', mode: 'add' } })
  try {
    const { transport: chat } = transport(agents, { agentDef: fresh })
    const started = systemPrompt()
    updatePromptPreferences({ design: { text: 'Use 4px spacing.', mode: 'add' } })
    await send(chat, 'first')
    agents.crash()
    await send(chat, 'second', [message('user', 'first'), message('assistant', 'done')])
    expect(agents.created).toHaveLength(2)
    expect(agents.prompts.map((prompt) => prompt.startsWith(started))).toEqual([true, true])
    await chat.destroy()
  } finally {
    updatePromptPreferences({ design: structuredClone(DEFAULT_APP_PREFERENCES.prompts.design) })
  }
})

test('a saved session the agent cannot continue is forgotten and no new session starts', async () => {
  await diagnostics.clear()
  const agents = fakeAgents({ resumeFails: true })
  const { transport: chat, sessions } = transport(agents, { resume: 'saved' })
  await expect(send(chat, 'next')).rejects.toBeInstanceOf(Error)
  expect(sessions).toEqual([null])
  expect(agents.created).toEqual([])
  expect(agents.prompts).toEqual([])
  expect(
    (await diagnostics.list()).find((event) => event.name === 'acp.transport.failed')?.attributes
  ).toMatchObject({ errorCode: '-32002' })
})

test('a missing Codex rollout is forgotten after ACP wraps it as an internal error', async () => {
  const agents = fakeAgents({ resumeError: new Error('no rollout found for thread id saved') })
  const { transport: chat, sessions } = transport(agents, { resume: 'saved', agentDef: codex })
  try {
    await expect(send(chat, 'next')).rejects.toMatchObject({
      cause: { name: 'AgentSessionResumeError', cause: { code: -32603 } }
    })
    expect(sessions).toEqual([null])
    expect(agents.created).toEqual([])
    expect(agents.prompts).toEqual([])
    expect(agents.kills()).toBe(1)
  } finally {
    await chat.destroy()
  }
})

test.each([resuming, codex])(
  'a temporary resume refusal keeps the saved session for $id',
  async (agentDef) => {
    await diagnostics.clear()
    const agents = fakeAgents({ resumeBusy: true })
    const { transport: chat, sessions } = transport(agents, { resume: 'saved', agentDef })
    try {
      await expect(send(chat, 'next')).rejects.toMatchObject({
        message: expect.stringContaining('Try again, or start a new chat.'),
        cause: {
          name: 'AgentSessionRetryError',
          cause: { code: -32600, data: { reason: 'thread_active_writer' } }
        }
      })
      expect(
        (await diagnostics.list()).find((event) => event.name === 'acp.transport.failed')
          ?.attributes
      ).toMatchObject({ errorCode: '-32600' })
      expect(sessions).toEqual([])
      expect(agents.prompts).toEqual([])
      expect(agents.kills()).toBe(1)

      await send(chat, 'next', [message('user', 'earlier'), message('assistant', 'reply')])
      expect(agents.resumed.map((request) => request.sessionId)).toEqual(['saved', 'saved'])
      expect(agents.created).toEqual([])
      expect(agents.prompts).toEqual(['next'])
    } finally {
      await chat.destroy()
    }
  }
)

test('an agent that never answers while starting does not keep the message waiting', async () => {
  const agents = fakeAgents({ answersSessions: false })
  const { transport: chat } = transport(agents, { startTimeoutMs: 20 })
  await expect(send(chat, 'first')).rejects.toBeInstanceOf(Error)
  expect(agents.kills()).toBeGreaterThan(0)
  expect(agents.prompts).toEqual([])
})

test('stopping while the agent starts stops the agent before it gets the message', async () => {
  const agents = fakeAgents({ answersSessions: false })
  const { transport: chat } = transport(agents)
  const stop = new AbortController()
  const sending = send(chat, 'first', [], stop.signal)
  await agents.sessionRequested
  stop.abort()
  await expect(sending).rejects.toBeInstanceOf(Error)
  expect(agents.kills()).toBeGreaterThan(0)
  expect(agents.prompts).toEqual([])
})

test('a reply stopped before the agent starts launches no agent', async () => {
  const agents = fakeAgents()
  const { transport: chat } = transport(agents)
  const stop = new AbortController()
  stop.abort()
  await expect(send(chat, 'first', [], stop.signal)).rejects.toBeInstanceOf(Error)
  expect(agents.spawns()).toBe(0)
  expect(agents.prompts).toEqual([])
})

test('a command lookup that finishes after the deadline launches no agent', async () => {
  const agents = fakeAgents({ lookupWaits: true })
  const { transport: chat } = transport(agents, { startTimeoutMs: 20 })
  await expect(send(chat, 'first')).rejects.toBeInstanceOf(Error)
  agents.finishLookup()
  // A task boundary runs everything the finished lookup queued, including a spawn.
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  expect(agents.spawns()).toBe(0)
})

test('a session is not saved when its first prompt fails before the agent takes it', async () => {
  const agents = fakeAgents({ turn: 'refused' })
  const { transport: chat, sessions } = transport(agents)
  const reply = await send(chat, 'first')
  expect(agents.prompts).toHaveLength(1)
  expect(reply).toContainEqual(expect.objectContaining({ type: 'error' }))
  expect(reply).toContainEqual({ type: 'finish', finishReason: 'error' })
  expect(sessions).toEqual([])
  await chat.destroy()
})

test('the chat shows what the agent answered, and diagnostics keep only its code', async () => {
  const agents = fakeAgents({ resumeBusy: true })
  const { transport: chat, agentErrors } = transport(agents, { resume: 'saved' })
  try {
    await expect(send(chat, 'next')).rejects.toThrow('Session in use')
    expect(agentErrors).toHaveLength(1)
    expect(diagnosticErrorDetails(agentErrors[0])).toMatchObject({
      errorCode: '-32600',
      message: null,
      stack: null
    })
  } finally {
    await chat.destroy()
  }
})

test("a failed prompt shows the agent's answer, and diagnostics keep only its code", async () => {
  const agents = fakeAgents({ turn: 'refused' })
  const { transport: chat, agentErrors } = transport(agents)
  const reply = await send(chat, 'first')
  expect(reply).toContainEqual({
    type: 'error',
    errorText: 'Internal error'
  })
  expect(agentErrors).toHaveLength(1)
  expect(diagnosticErrorDetails(agentErrors[0])).toMatchObject({
    errorCode: '-32603',
    message: null
  })
  await chat.destroy()
})

test('a session is saved once the agent answers, even when the turn is cut off', async () => {
  const agents = fakeAgents({ turn: 'cut-off' })
  const { transport: chat, sessions } = transport(agents)
  await send(chat, 'first')
  expect(sessions).toEqual(['session-1'])
  await chat.destroy()
})

test('a startup step outside the agent connection is bounded by the deadline too', async () => {
  const agents = fakeAgents({ tokenHangs: true })
  const { transport: chat } = transport(agents, { startTimeoutMs: 20 })
  await expect(send(chat, 'first')).rejects.toBeInstanceOf(Error)
  await agents.killed
  expect(agents.prompts).toEqual([])
})

test('a subagent’s work is known by its session and kept in its own transcript', async () => {
  const toolCall = (toolCallId: string): SessionUpdate => ({
    sessionUpdate: 'tool_call',
    toolCallId,
    title: 'mcp__open-pencil__create_shape',
    status: 'pending'
  })
  const agents = fakeAgents({
    updates: [
      { update: { sessionUpdate: 'subagent_update', sessionId: 'subagent-1', title: 'Layout' } },
      {
        session: 'subagent-1',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Mine' } }
      },
      { session: 'subagent-1', update: toolCall('call-inner') },
      // The subagent starts one of its own, which it describes on its session.
      {
        session: 'subagent-1',
        update: { sessionUpdate: 'subagent_update', sessionId: 'subagent-2', title: 'Nested' }
      },
      { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Ours' } } },
      { update: toolCall('call-own') }
    ]
  })
  const { transport: chat } = transport(agents)
  /** The subagent of a call, as OpenPencil's MCP server sees it; `linkTools` names the chat. */
  const subagentOf = (call: string) =>
    withSubagent({ session: 'session-1', kind: 'acp', chat: 'chat', call }).subagent
  try {
    const chunks = await send(chat, 'go')
    expect(agents.capabilities).toMatchObject([{ subagents: {} }])
    expect(subagentOf('call-inner')).toBe('subagent-1')
    expect(subagentOf('call-own')).toBeUndefined()
    // The reply's own text is the agent's; the subagent's is its transcript's.
    const text = chunks.flatMap((chunk) => (chunk.type === 'text-delta' ? [chunk.delta] : []))
    expect(text.join('')).toBe('Ours')
    const transcript = chunks.findLast((chunk) => chunk.type === SUBAGENT_PART)
    expect(
      transcript && 'data' in transcript
        ? subagentTranscript({ type: SUBAGENT_PART, data: transcript.data })
        : null
    ).toMatchObject({
      session: 'subagent-1',
      title: 'Layout',
      parts: expect.arrayContaining([expect.objectContaining({ type: 'text', text: 'Mine' })])
    })
    const nested = chunks.findLast(
      (chunk) => chunk.type === SUBAGENT_PART && 'id' in chunk && chunk.id === 'subagent-2'
    )
    expect(
      nested && 'data' in nested
        ? subagentTranscript({ type: SUBAGENT_PART, data: nested.data })
        : null
    ).toMatchObject({ session: 'subagent-2', title: 'Nested' })
  } finally {
    restAgents('acp')
    await chat.destroy()
  }
})

test('the agent is put on the profile’s model before it gets the first prompt', async () => {
  const agents = fakeAgents({ configOptions: MODEL_OPTIONS })
  const { transport: chat } = transport(agents, { model: 'opus' })
  await send(chat, 'first')
  expect(agents.calls).toEqual(['model opus', 'prompt'])
  await chat.destroy()
})

/** An effort option as Codex offers it, under its own ID. */
const EFFORT_OPTION: SessionConfigOption = {
  id: 'reasoning_effort',
  name: 'Effort',
  type: 'select',
  category: 'thought_level',
  currentValue: 'medium',
  options: ['medium', 'ultra'].map((value) => ({ value, name: value.toUpperCase() }))
}

/** Codex's collaboration mode, which holds its Plan mode, on `current`. */
function collaborationOption(current: string): SessionConfigOption {
  return {
    id: 'collaboration_mode',
    name: 'Collaboration mode',
    type: 'select',
    category: 'collaboration_mode',
    currentValue: current,
    options: ['default', 'plan'].map((value) => ({ value, name: value }))
  }
}

/** Codex's sandbox presets. */
const SANDBOX_OPTION: SessionConfigOption = {
  id: 'mode',
  name: 'Mode',
  type: 'select',
  category: 'mode',
  currentValue: 'agent',
  options: ['read-only', 'agent'].map((value) => ({ value, name: value }))
}

/** Codex's modes: its sandbox presets, and Plan in an option of its own. */
const MODE_OPTIONS = [SANDBOX_OPTION, collaborationOption('default')]

const later = [message('user', 'first'), message('assistant', 'done')]

test('a session opens on the chat’s effort, and a later choice applies before the next prompt', async () => {
  const agents = fakeAgents({ configOptions: [EFFORT_OPTION] })
  let effort = 'ultra'
  const { transport: chat, offered } = transport(agents, {
    choices: () => ({ thought_level: effort })
  })
  await send(chat, 'first')
  effort = 'medium'
  await send(chat, 'second', later)
  await send(chat, 'third', later)
  expect(agents.calls).toEqual([
    'reasoning_effort ultra',
    'prompt',
    'reasoning_effort medium',
    'prompt',
    'prompt'
  ])
  expect(offered.map((reported) => reported?.thought_level?.current)).toEqual(['ultra', 'medium'])
  expect(offered[0]?.thought_level?.values.map((value) => value.name)).toEqual(['MEDIUM', 'ULTRA'])
  await chat.destroy()
  expect(offered.at(-1)).toBeNull()
})

test('a session keeps the agent’s effort while the chat names none', async () => {
  const agents = fakeAgents({ configOptions: [EFFORT_OPTION] })
  const { transport: chat, offered } = transport(agents)
  await send(chat, 'first')
  expect(agents.calls).toEqual(['prompt'])
  expect(offered[0]?.thought_level?.current).toBe('medium')
  await chat.destroy()
})

test('a session opens on the chat’s modes, and Plan applies before the next prompt', async () => {
  const agents = fakeAgents({ configOptions: [EFFORT_OPTION, ...MODE_OPTIONS] })
  let choices: AgentChoices = { mode: 'read-only' }
  const { transport: chat, offered } = transport(agents, { choices: () => choices })
  await send(chat, 'first')
  choices = { mode: 'read-only', collaboration_mode: 'plan' }
  await send(chat, 'second', later)
  expect(agents.calls).toEqual(['mode read-only', 'prompt', 'collaboration_mode plan', 'prompt'])
  const last = offered.at(-1)
  expect([last?.mode?.current, last?.collaboration_mode?.current]).toEqual(['read-only', 'plan'])
  expect(last?.mode?.name).toBe('Mode')
  await chat.destroy()
})

test('the chat hears of a mode the agent left on its own, but not of one it asked for', async () => {
  // Approving the plan moves Codex back to its default collaboration mode during the turn.
  const left = [SANDBOX_OPTION, collaborationOption('default')]
  const agents = fakeAgents({
    configOptions: MODE_OPTIONS,
    updates: [{ update: { sessionUpdate: 'config_option_update', configOptions: left } }]
  })
  let choices: AgentChoices = {}
  const { transport: chat, agentChose } = transport(agents, { choices: () => choices })
  await send(chat, 'first')
  choices = { collaboration_mode: 'plan' }
  await send(chat, 'second', later)
  expect(agentChose).toEqual([{ collaboration_mode: 'default' }])
  await chat.destroy()
})

test('an option change the reply stopped waiting for is asked again once the chat names another', async () => {
  const agents = fakeAgents({ configOptions: [EFFORT_OPTION], choicesWait: true })
  let effort = ''
  const { transport: chat, offered } = transport(agents, {
    choices: () => ({ thought_level: effort })
  })
  await send(chat, 'first')
  effort = 'ultra'
  const stop = new AbortController()
  const stopped = send(chat, 'second', later, stop.signal)
  stop.abort()
  expect(stopped).rejects.toThrow('The request was stopped.')
  await stopped.catch(() => undefined)
  // The agent takes the change after all, then the chat goes back to the effort it ran on.
  agents.answerChoices()
  effort = 'medium'
  await send(chat, 'third', later)
  expect(agents.calls).toEqual([
    'prompt',
    'reasoning_effort ultra',
    'reasoning_effort medium',
    'prompt'
  ])
  expect(offered.at(-1)?.thought_level?.current).toBe('medium')
  await chat.destroy()
})

test('the chat hears of a mode the agent left while OpenPencil’s tools connected', async () => {
  const agents = fakeAgents({
    configOptions: MODE_OPTIONS,
    startupOptions: [SANDBOX_OPTION, collaborationOption('default')]
  })
  const { transport: chat, agentChose } = transport(agents, {
    choices: () => ({ collaboration_mode: 'plan' })
  })
  await send(chat, 'first')
  expect(agentChose).toEqual([{ collaboration_mode: 'default' }])
  await chat.destroy()
})

test('a session reports the options its agent changed while OpenPencil’s tools connected', async () => {
  const startupOptions = [{ ...EFFORT_OPTION, currentValue: 'ultra' }]
  const agents = fakeAgents({ configOptions: [EFFORT_OPTION], startupOptions })
  const { transport: chat, offered } = transport(agents)
  await send(chat, 'first')
  expect(offered.map((reported) => reported?.thought_level?.current)).toEqual(['ultra'])
  await chat.destroy()
})

test('stopping a running OpenCode script leaves it in the chat with its code', async () => {
  const call = { toolCallId: 'script', kind: 'other', title: 'execute' } as const
  const rawInput = { code: 'return await tools["open-pencil"].render({});' }
  const agents = fakeAgents({
    turn: 'running',
    updates: [
      {
        update: {
          ...call,
          sessionUpdate: 'tool_call',
          name: 'execute',
          status: 'pending',
          rawInput: {}
        }
      },
      {
        update: { ...call, sessionUpdate: 'tool_call_update', status: 'in_progress', rawInput }
      },
      {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Running' }
        }
      }
    ]
  })
  const { transport: agentChat } = transport(agents)
  const chat = new Chat<UIMessage>({ transport: agentChat })
  const running = createDeferred<undefined>()
  const unwatch = watch(
    () =>
      chat.messages.at(-1)?.parts.some((part) => part.type === 'text' && part.text === 'Running'),
    (reached) => reached && running.resolve(undefined),
    { flush: 'sync', deep: true }
  )
  const sending = chat.sendMessage({ text: 'Draw' })
  try {
    await running.promise
    await chat.stop()
    await sending
  } finally {
    unwatch()
    await agentChat.destroy()
  }
  expect(chat.messages.at(-1)?.parts).toContainEqual(
    expect.objectContaining({ type: 'tool-execute', state: 'input-available', input: rawInput })
  )
})
