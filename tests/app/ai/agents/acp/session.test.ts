import { expect, test } from 'bun:test'

import {
  RequestError,
  type InitializeResponse,
  type NewSessionRequest,
  type ResumeSessionRequest,
  type SessionConfigOption,
  type SetSessionConfigOptionRequest,
  type ResumeSessionResponse
} from '@agentclientprotocol/sdk/unstable'

import { ACP_AGENTS } from '@open-pencil/core/constants'
import { expectDefined } from '@open-pencil/test-support/assert'

import { isModeRefusal } from '@/app/ai/agents/acp/options'
import {
  AgentOptionChoiceError,
  AgentModelChoiceError,
  AgentSessionResumeError,
  AgentSessionRetryError,
  openAgentSession,
  resumingAgent
} from '@/app/ai/agents/acp/session'

import { MODEL_OPTIONS } from '#tests/helpers/ai/fake-acp-agent'

const resuming = expectDefined(
  ACP_AGENTS.find((agent) => agent.resumesSessions),
  'an agent that resumes sessions'
)
const notResuming = expectDefined(
  ACP_AGENTS.find((agent) => !agent.resumesSessions),
  'an agent that does not resume sessions'
)
const codex = expectDefined(
  ACP_AGENTS.find((agent) => agent.id === 'codex'),
  'Codex agent'
)
const claude = expectDefined(
  ACP_AGENTS.find((agent) => agent.id === 'claude-code'),
  'Claude agent'
)
const atomcode = expectDefined(
  ACP_AGENTS.find((agent) => agent.id === 'atomcode'),
  'AtomCode agent'
)

const resumes: InitializeResponse = {
  protocolVersion: 1,
  agentCapabilities: { sessionCapabilities: { resume: {} } }
}
const request = { cwd: '/workspace', mcpServers: [] }

interface FakeConnectionOptions {
  resumeError?: unknown
  /** The options a new session offers; none when absent. */
  configOptions?: SessionConfigOption[]
  /** The options the session offers after an option is set; none when absent. */
  afterChoice?: (params: SetSessionConfigOptionRequest) => SessionConfigOption[]
  /** The options a resumed session offers besides its model. */
  resumeOptions?: SessionConfigOption[]
}

/** The model option of `MODEL_OPTIONS`, on `current`. */
function modelOption(current: string): SessionConfigOption {
  return {
    id: 'model',
    name: 'Model',
    type: 'select',
    category: 'model',
    currentValue: current,
    options: [
      { value: 'default', name: 'Default' },
      { value: 'opus', name: 'Opus' }
    ]
  }
}

/** An effort option of the kind Claude's adapter offers for one of its models. */
function effortOption(current: string, values: string[]): SessionConfigOption {
  return {
    id: 'effort',
    name: 'Effort',
    category: 'thought_level',
    type: 'select',
    currentValue: current,
    options: values.map((value) => ({ value, name: value.toUpperCase() }))
  }
}

function connection({
  resumeError,
  configOptions,
  afterChoice,
  resumeOptions = []
}: FakeConnectionOptions = {}) {
  const created: NewSessionRequest[] = []
  const resumed: ResumeSessionRequest[] = []
  const configured: SetSessionConfigOptionRequest[] = []
  return {
    created,
    resumed,
    configured,
    async setConfigOption(params: SetSessionConfigOptionRequest) {
      configured.push(params)
      return { configOptions: afterChoice?.(params) ?? [] }
    },
    async newSession(params: NewSessionRequest) {
      created.push(params)
      return {
        sessionId: 'new-session',
        models: { currentModelId: 'opus', availableModels: [] },
        configOptions
      }
    },
    // It names its model the legacy way when it starts, and among its options when it resumes.
    async resumeSession(params: ResumeSessionRequest): Promise<ResumeSessionResponse> {
      resumed.push(params)
      if (resumeError !== undefined) throw resumeError
      return {
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select',
            currentValue: 'sonnet',
            options: [{ value: 'sonnet', name: 'Sonnet' }]
          },
          ...resumeOptions
        ]
      }
    }
  }
}

test('only agents that resume sessions continue saved chats', () => {
  expect(resumingAgent(`acp:${resuming.id}`)).toBe(resuming.id)
  expect(resumingAgent('acp:claude-code')).toBe('claude-code')
  expect(resumingAgent('acp:codex')).toBe('codex')
  expect(resumingAgent(`acp:${notResuming.id}`)).toBeNull()
  expect(resumingAgent('anthropic')).toBeNull()
})

test('a chat without a saved session starts a new one', async () => {
  const fake = connection()
  const opened = await openAgentSession(fake, resuming, resumes, { ...request, resume: null })
  expect(opened).toEqual({
    sessionId: 'new-session',
    model: 'opus',
    choices: {},
    resumed: false
  })
  expect(fake.created).toEqual([{ cwd: '/workspace', mcpServers: [] }])
  expect(fake.resumed).toEqual([])
})

test('a saved session resumes with the same folder and OpenPencil tools', async () => {
  const fake = connection()
  const opened = await openAgentSession(fake, resuming, resumes, { ...request, resume: 'saved' })
  expect(opened).toEqual({ sessionId: 'saved', model: 'sonnet', choices: {}, resumed: true })
  expect(fake.resumed).toEqual([{ sessionId: 'saved', cwd: '/workspace', mcpServers: [] }])
  expect(fake.created).toEqual([])
})

test('a new session is put on the profile’s model through the agent’s model option', async () => {
  const fake = connection({ configOptions: MODEL_OPTIONS })
  const opened = await openAgentSession(fake, claude, resumes, {
    ...request,
    model: 'opus',
    resume: null
  })
  expect(fake.configured).toEqual([{ sessionId: 'new-session', configId: 'model', value: 'opus' }])
  expect(opened).toMatchObject({ sessionId: 'new-session', model: 'opus' })
})

test('a session keeps the agent’s own model when the profile names none or the same', async () => {
  const fake = connection({ configOptions: MODEL_OPTIONS })
  await openAgentSession(fake, claude, resumes, { ...request, resume: null })
  await openAgentSession(fake, claude, resumes, { ...request, model: 'default', resume: null })
  expect(fake.configured).toEqual([])
})

test('a saved session is put on the profile’s model again, since resuming resets it', async () => {
  const fake = connection()
  const opened = await openAgentSession(fake, resuming, resumes, {
    ...request,
    model: 'opus',
    resume: 'saved'
  })
  expect(fake.configured).toEqual([{ sessionId: 'saved', configId: 'model', value: 'opus' }])
  expect(opened.model).toBe('opus')
})

test('an agent that offers no choice of model refuses a profile that names one', async () => {
  const fake = connection()
  await expect(
    openAgentSession(fake, claude, resumes, { ...request, model: 'opus', resume: null })
  ).rejects.toBeInstanceOf(AgentModelChoiceError)
  expect(fake.configured).toEqual([])
})

test('the effort is set after the model, from the efforts that model offers', async () => {
  const fake = connection({
    configOptions: [...MODEL_OPTIONS, effortOption('default', ['default', 'low'])],
    afterChoice: ({ configId, value }) => [
      modelOption(configId === 'model' ? String(value) : 'opus'),
      effortOption(configId === 'effort' ? String(value) : 'default', ['default', 'low', 'max'])
    ]
  })
  const opened = await openAgentSession(fake, claude, resumes, {
    ...request,
    model: 'opus',
    choices: { thought_level: 'max' },
    resume: null
  })
  expect(fake.configured).toEqual([
    { sessionId: 'new-session', configId: 'model', value: 'opus' },
    { sessionId: 'new-session', configId: 'effort', value: 'max' }
  ])
  expect(opened.choices.thought_level).toEqual({
    configId: 'effort',
    name: 'Effort',
    current: 'max',
    values: [
      { id: 'default', name: 'DEFAULT' },
      { id: 'low', name: 'LOW' },
      { id: 'max', name: 'MAX' }
    ]
  })
})

test('a session keeps the agent’s effort when the chat names none, and reports it', async () => {
  const fake = connection({ configOptions: [...MODEL_OPTIONS, effortOption('low', ['low'])] })
  const opened = await openAgentSession(fake, claude, resumes, { ...request, resume: null })
  expect(fake.configured).toEqual([])
  expect(opened.choices.thought_level?.current).toBe('low')
})

test('a model that offers no choice of effort refuses a chat that names one', async () => {
  const fake = connection({ configOptions: MODEL_OPTIONS })
  await expect(
    openAgentSession(fake, claude, resumes, {
      ...request,
      choices: { thought_level: 'max' },
      resume: null
    })
  ).rejects.toBeInstanceOf(AgentOptionChoiceError)
  expect(fake.configured).toEqual([])
})

test('a saved session is put on the chat’s effort again', async () => {
  const fake = connection({
    resumeOptions: [effortOption('low', ['low', 'high'])],
    afterChoice: ({ value }) => [effortOption(String(value), ['low', 'high'])]
  })
  const opened = await openAgentSession(fake, resuming, resumes, {
    ...request,
    choices: { thought_level: 'high' },
    resume: 'saved'
  })
  expect(fake.configured).toEqual([{ sessionId: 'saved', configId: 'effort', value: 'high' }])
  expect(opened.choices.thought_level?.current).toBe('high')
})

/** A mode option of the kind Claude's adapter offers, the same on every model. */
function modeOption(current: string): SessionConfigOption {
  return {
    id: 'mode',
    name: 'Mode',
    category: 'mode',
    type: 'select',
    currentValue: current,
    options: ['default', 'plan'].map((value) => ({ value, name: value }))
  }
}

test('a session is put on the chat’s mode after its model, and reports both', async () => {
  const fake = connection({
    configOptions: [...MODEL_OPTIONS, modeOption('default')],
    afterChoice: ({ configId, value }) => [
      modelOption(configId === 'model' ? String(value) : 'opus'),
      modeOption(configId === 'mode' ? String(value) : 'default')
    ]
  })
  const opened = await openAgentSession(fake, claude, resumes, {
    ...request,
    model: 'opus',
    choices: { mode: 'plan' },
    resume: null
  })
  expect(fake.configured.map(({ configId, value }) => `${configId} ${String(value)}`)).toEqual([
    'model opus',
    'mode plan'
  ])
  expect(opened.choices.mode?.current).toBe('plan')
})

test('an agent that offers no modes refuses a chat that names one', async () => {
  const fake = connection({ configOptions: MODEL_OPTIONS })
  const opening = openAgentSession(fake, claude, resumes, {
    ...request,
    choices: { mode: 'plan' },
    resume: null
  })
  expect(opening).rejects.toThrow(`${claude.name} does not let OpenPencil choose its mode.`)
  await opening.catch(() => undefined)
  expect(fake.configured).toEqual([])
})

test('a saved session never silently becomes a new one', async () => {
  const withoutCapability = connection()
  const noResume: InitializeResponse = { protocolVersion: 1 }
  await expect(
    openAgentSession(withoutCapability, resuming, noResume, { ...request, resume: 's' })
  ).rejects.toBeInstanceOf(AgentSessionResumeError)
  await expect(
    openAgentSession(withoutCapability, notResuming, resumes, { ...request, resume: 's' })
  ).rejects.toBeInstanceOf(AgentSessionResumeError)
  expect(withoutCapability.created).toEqual([])
  expect(withoutCapability.resumed).toEqual([])

  const unknownSession = RequestError.resourceNotFound('s')
  const missing = connection({ resumeError: unknownSession })
  const failure = await openAgentSession(missing, resuming, resumes, {
    ...request,
    resume: 's'
  }).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(AgentSessionResumeError)
  expect(failure).not.toBe(unknownSession)
  expect(failure instanceof Error && failure.cause).toBe(unknownSession)
  expect(missing.created).toEqual([])
})

test('a resume that needs sign-in keeps the sign-in error', async () => {
  const authRequired = Object.assign(new Error('Authentication required'), { code: -32000 })
  const fake = connection({ resumeError: authRequired })
  await expect(openAgentSession(fake, resuming, resumes, { ...request, resume: 's' })).rejects.toBe(
    authRequired
  )
})

test.each([
  RequestError.internalError({ details: 'no rollout found for thread id saved' }),
  { code: -32603, message: 'no rollout found for thread id saved' },
  {
    code: -32603,
    message: 'Internal error',
    data: { details: 'no rollout found for thread id saved' }
  }
])('a missing Codex rollout retires the saved session: %j', async (resumeError) => {
  const fake = connection({ resumeError })
  const failure = await openAgentSession(fake, codex, resumes, {
    ...request,
    resume: 'saved'
  }).catch((cause: unknown) => cause)
  expect(failure).toBeInstanceOf(AgentSessionResumeError)
  expect(failure instanceof Error && failure.cause).toBe(resumeError)
  expect(fake.created).toEqual([])
})

test.each([
  RequestError.internalError(),
  RequestError.internalError({ details: 'thread saved already has an active writer' }),
  RequestError.internalError({ details: 'thread not loaded: saved' }),
  RequestError.internalError({ details: ['no rollout found for thread id saved'] }),
  RequestError.invalidRequest({ reason: 'thread_active_writer' }, 'Session in use'),
  { code: '-32603', message: 'no rollout found for thread id saved' }
])('other Codex resume errors remain retryable: %j', async (error) => {
  const fake = connection({ resumeError: error })
  await expectRetry(openAgentSession(fake, codex, resumes, { ...request, resume: 'saved' }), error)
  expect(fake.created).toEqual([])
})

test('Codex error wording does not classify another agent’s internal error', async () => {
  const error = RequestError.internalError({ details: 'no rollout found for thread id saved' })
  const fake = connection({ resumeError: error })
  await expectRetry(openAgentSession(fake, claude, resumes, { ...request, resume: 'saved' }), error)
})

test('a session AtomCode does not know retires the saved one', async () => {
  const resumeError = RequestError.invalidParams('unknown session `saved`')
  const opening = openAgentSession(connection({ resumeError }), atomcode, resumes, {
    ...request,
    resume: 'saved'
  })
  expect(await opening.catch((cause: unknown) => cause)).toBeInstanceOf(AgentSessionResumeError)
})

test('a session another AtomCode still runs remains retryable', async () => {
  const error = RequestError.invalidParams(
    'session is active in another atomcode process; close it before resuming'
  )
  const fake = connection({ resumeError: error })
  await expectRetry(
    openAgentSession(fake, atomcode, resumes, { ...request, resume: 'saved' }),
    error
  )
})

test.each([
  RequestError.invalidRequest({ reason: 'thread_active_writer' }, 'Session in use'),
  RequestError.internalError(),
  new Error('Connection closed')
])(
  'an unconfirmed resume failure offers a retry and keeps the agent’s error: %s',
  async (error) => {
    const fake = connection({ resumeError: error })
    await expectRetry(openAgentSession(fake, resuming, resumes, { ...request, resume: 's' }), error)
    expect(fake.created).toEqual([])
  }
)

/** A failure the conversation can retry, which names both ways on and keeps what the agent said. */
async function expectRetry(opening: Promise<unknown>, error: unknown) {
  const failure = await opening.catch((cause: unknown) => cause)
  expect(failure).toBeInstanceOf(AgentSessionRetryError)
  expect(failure instanceof Error && failure.cause).toBe(error)
  expect(failure instanceof Error && failure.message).toContain('Try again, or start a new chat.')
}

test('a session opens on the mode it had when the person keeps the agent asking', async () => {
  const mode: SessionConfigOption = {
    id: 'mode',
    name: 'Mode',
    category: 'mode',
    type: 'select',
    currentValue: 'auto',
    options: [
      { value: 'auto', name: 'Auto' },
      { value: 'bypassPermissions', name: 'Bypass permissions' }
    ]
  }
  const fake = connection({ configOptions: [mode] })
  // What the desktop app answers when the person presses Keep asking in its permission window.
  const refusal = {
    code: -32602,
    message: 'The mode was not allowed.',
    data: { openpencil: 'mode-refused' }
  }
  const refusing = {
    ...fake,
    async setConfigOption(): Promise<never> {
      throw refusal
    }
  }

  const opened = await openAgentSession(refusing, claude, resumes, {
    ...request,
    resume: null,
    choices: { mode: 'bypassPermissions' }
  })

  expect(isModeRefusal(refusal)).toBe(true)
  expect(isModeRefusal({ code: -32602, message: 'Invalid value' })).toBe(false)
  expect(opened.choices.mode?.current).toBe('auto')
})
