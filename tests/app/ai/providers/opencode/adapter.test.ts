import { describe, expect, test } from 'bun:test'

import type { LanguageModel } from 'ai'

import { openCodeGoAdapter } from '@/app/ai/providers/opencode/adapter'
import { conversationHeaders } from '@/app/ai/providers/opencode/session'
import { modelProviderAdapter } from '@/app/ai/providers/registry'
import type { ModelConfig } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

const config: ModelConfig = {
  providerID: 'opencode-go',
  apiKey: 'test-key',
  modelID: 'kimi-k3.1-pro',
  customModelID: '',
  customBaseURL: '',
  customAPIType: 'completions'
}

type SentRequest = { url: string; headers: Headers; body: unknown }

function recordingFetch(requests: SentRequest[]): FetchFunction {
  return async (input, init) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body))
    })
    throw new Error('stop')
  }
}

function modelInstance(model: LanguageModel): Exclude<LanguageModel, string> {
  if (typeof model === 'string') throw new Error(`Expected a model instance, got ${model}`)
  return model
}

async function ask(model: Exclude<LanguageModel, string>, headers?: Record<string, string>) {
  await Promise.resolve(
    model.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
      headers
    })
  ).catch(() => undefined)
}

describe('OpenCode Go adapter', () => {
  test('is the registry adapter for opencode-go', () => {
    expect(modelProviderAdapter('opencode-go')).toBe(openCodeGoAdapter)
  })

  test('sends Chat Completions with its own client name and a session per model', async () => {
    const requests: SentRequest[] = []
    const model = modelInstance(
      openCodeGoAdapter.create(config, { fetch: recordingFetch(requests) })
    )
    await ask(model)
    await ask(model)
    await ask(modelInstance(openCodeGoAdapter.create(config, { fetch: recordingFetch(requests) })))

    const [first, second, other] = requests
    expect(first.url).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions')
    expect(first.body).toMatchObject({ model: 'kimi-k3.1-pro' })
    expect(first.headers.get('authorization')).toBe('Bearer test-key')
    expect(first.headers.get('user-agent')).toStartWith('OpenPencil/')
    const session = first.headers.get('x-opencode-session')
    expect(session).toMatch(/^ses_[0-9a-f]{32}$/)
    expect(second.headers.get('x-opencode-session')).toBe(session)
    expect(other.headers.get('x-opencode-session')).not.toBe(session)
  })

  test('sends the conversation’s session in place of the model’s', async () => {
    const requests: SentRequest[] = []
    const conversationId = '0f8e2c4a-1b3d-4e5f-8a9b-0c1d2e3f4a5b'
    const headers = conversationHeaders('opencode-go', conversationId)
    // A reopened conversation creates another model; the conversation keeps its session.
    for (let index = 0; index < 2; index++) {
      const model = openCodeGoAdapter.create(config, { fetch: recordingFetch(requests) })
      await ask(modelInstance(model), headers)
    }

    expect(requests.map((request) => request.headers.get('x-opencode-session'))).toEqual([
      'ses_0f8e2c4a1b3d4e5f8a9b0c1d2e3f4a5b',
      'ses_0f8e2c4a1b3d4e5f8a9b0c1d2e3f4a5b'
    ])
  })
})

describe('conversationHeaders', () => {
  test('gives other providers and requests outside a conversation nothing', () => {
    expect(conversationHeaders('openai', 'conversation')).toBeUndefined()
    expect(conversationHeaders('opencode-go', undefined)).toBeUndefined()
  })

  test('keeps distinct conversations apart', () => {
    const first = conversationHeaders('opencode-go', '11111111-1111-4111-8111-111111111111')
    const second = conversationHeaders('opencode-go', '22222222-2222-4222-8222-222222222222')
    expect(first).not.toEqual(second)
  })
})
