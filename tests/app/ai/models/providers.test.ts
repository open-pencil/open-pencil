import { describe, expect, test } from 'bun:test'

import type { LanguageModel } from 'ai'
import * as v from 'valibot'

import { AI_PROVIDERS, providerKind } from '@open-pencil/core/constants'
import type { AIProviderID } from '@open-pencil/core/constants'

import { resolveLanguageModelID } from '@/app/ai/models/language-model'
import { resolveProviderModel } from '@/app/ai/models/reasoning/floors'
import { reasoningCallSettings } from '@/app/ai/models/reasoning/settings'
import type { ThinkingLevel } from '@/app/ai/models/types'
import { createAnthropicCompatibleAdapter } from '@/app/ai/providers/compatible'
import { modelProviderAdapter } from '@/app/ai/providers/registry'
import { providerTakesWebPImages } from '@/app/ai/providers/tool-images'
import type { ModelConfig } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

function languageModelInstance(model: LanguageModel): Exclude<LanguageModel, string> {
  if (typeof model === 'string') throw new Error(`Expected a model instance, got ${model}`)
  return model
}

/** The JSON body a curated model sends at a thinking level, with its reasoning floor applied. */
async function thinkingRequestBody(
  providerID: AIProviderID,
  modelID: string,
  level: ThinkingLevel
): Promise<unknown> {
  let requestBody = ''
  const fetchSpy: FetchFunction = async (_input, init) => {
    requestBody = String(init?.body)
    throw new Error('stop')
  }
  const model = languageModelInstance(
    modelProviderAdapter(providerID).create(
      {
        providerID,
        apiKey: 'test-key',
        modelID,
        customModelID: '',
        customBaseURL: '',
        customAPIType: 'completions'
      },
      { fetch: fetchSpy }
    )
  )
  const known = await resolveProviderModel(providerID, modelID)
  await Promise.resolve(
    model.doGenerate({
      ...reasoningCallSettings(providerID, level, known?.minReasoningEffort),
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]
    })
  ).catch(() => undefined)
  return JSON.parse(requestBody)
}

describe('resolveLanguageModelID', () => {
  test('uses the selected OpenRouter model when no custom model is configured', () => {
    expect(
      resolveLanguageModelID({
        providerID: 'openrouter',
        modelID: 'anthropic/claude-sonnet-4.6',
        customModelID: ''
      })
    ).toBe('anthropic/claude-sonnet-4.6')
  })

  test('uses a custom OpenRouter model ID when provided', () => {
    expect(
      resolveLanguageModelID({
        providerID: 'openrouter',
        modelID: 'anthropic/claude-sonnet-4.6',
        customModelID: '  meta-llama/llama-3.3-70b-instruct  '
      })
    ).toBe('meta-llama/llama-3.3-70b-instruct')
  })
})

describe('model provider registry', () => {
  test('offers the M4 context window alongside the default Flash model when offline', () => {
    const provider = AI_PROVIDERS.find(({ id }) => id === 'minimax')
    expect(provider?.defaultModel).toBe('MiniMax-M3.1-Flash')
    expect(provider?.models.find(({ id }) => id === 'MiniMax-M4')?.contextWindow).toBe(1_000_000)
  })

  test('reads and replays MiniMax reasoning alongside tool calls', async () => {
    let requestBody = ''
    const model = languageModelInstance(
      modelProviderAdapter('minimax').create(
        {
          providerID: 'minimax',
          apiKey: 'test-key',
          modelID: 'MiniMax-M4',
          customModelID: '',
          customBaseURL: '',
          customAPIType: 'completions'
        },
        {
          fetch: async (_url, init) => {
            requestBody = String(init?.body)
            return Response.json({
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', reasoning_content: 'checked', content: 'done' },
                  finish_reason: 'stop'
                }
              ],
              usage: { prompt_tokens: 8, completion_tokens: 3, total_tokens: 11 }
            })
          }
        }
      )
    )
    const result = await model.doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'inspect the selection' }] },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'need the selection' },
            { type: 'tool-call', toolCallId: 'tool-1', toolName: 'selection', input: {} }
          ]
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'tool-1',
              toolName: 'selection',
              output: { type: 'text', value: 'rectangle' }
            }
          ]
        }
      ]
    })
    expect(JSON.parse(requestBody).messages[1]).toMatchObject({
      reasoning_content: 'need the selection',
      tool_calls: [{ id: 'tool-1', function: { name: 'selection' } }]
    })
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: 'reasoning', text: 'checked' })
    )
  })

  test('reports token usage for streamed MiniMax replies', async () => {
    // MiniMax, like the Chat Completions API, sends a usage chunk only when the request asks.
    const UsageRequest = v.object({ stream_options: v.object({ include_usage: v.literal(true) }) })
    const fetchSpy: FetchFunction = async (_input, init) => {
      const asksForUsage = v.safeParse(
        v.pipe(v.string(), v.parseJson(), UsageRequest),
        String(init?.body)
      ).success
      const chunks = [
        { choices: [{ index: 0, delta: { role: 'assistant', content: 'done' } }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
        ...(asksForUsage
          ? [{ choices: [], usage: { prompt_tokens: 8, completion_tokens: 3, total_tokens: 11 } }]
          : [])
      ]
      const events = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')
      return new Response(`${events}data: [DONE]\n\n`, {
        headers: { 'content-type': 'text/event-stream' }
      })
    }
    const model = languageModelInstance(
      modelProviderAdapter('minimax').create(
        {
          providerID: 'minimax',
          apiKey: 'test-key',
          modelID: 'MiniMax-M4',
          customModelID: '',
          customBaseURL: '',
          customAPIType: 'completions'
        },
        { fetch: fetchSpy }
      )
    )

    const { stream } = await model.doStream({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]
    })
    let finish: unknown
    for await (const part of stream) if (part.type === 'finish') finish = part

    expect(finish).toMatchObject({
      usage: { inputTokens: { total: 8 }, outputTokens: { total: 3 } }
    })
  })

  test.each(['MiniMax-M3.1-Flash', 'MiniMax-M4', 'MiniMax-M3', 'MiniMax-M2.7'])(
    'sends %s through the OpenAI-compatible chat endpoint',
    async (modelID) => {
      let requestURL = ''
      let requestBody = ''
      const fetchSpy: FetchFunction = async (input, init) => {
        requestURL = String(input)
        requestBody = String(init?.body)
        throw new Error('stop')
      }
      const config: ModelConfig = {
        providerID: 'minimax',
        apiKey: 'test-key',
        modelID,
        customModelID: '',
        customBaseURL: '',
        customAPIType: 'completions'
      }

      const model = languageModelInstance(
        modelProviderAdapter('minimax').create(config, { fetch: fetchSpy })
      )
      await Promise.resolve(
        model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })
      ).catch(() => undefined)

      const body: unknown = JSON.parse(requestBody)
      expect(requestURL).toBe('https://api.minimax.io/v1/chat/completions')
      expect(body).toMatchObject({ model: modelID })
      expect(body).not.toHaveProperty('reasoning_effort')
      expect(body).not.toHaveProperty('thinking')
    }
  )

  test('sends OpenCode Go its own client name and one session per conversation', async () => {
    const requests: { url: string; headers: Headers; body: unknown }[] = []
    const fetchSpy: FetchFunction = async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body))
      })
      throw new Error('stop')
    }
    const config: ModelConfig = {
      providerID: 'opencode-go',
      apiKey: 'test-key',
      modelID: 'kimi-k3.1-pro',
      customModelID: '',
      customBaseURL: '',
      customAPIType: 'completions'
    }
    const ask = (model: Exclude<LanguageModel, string>) =>
      Promise.resolve(
        model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })
      ).catch(() => undefined)
    const adapter = modelProviderAdapter('opencode-go')
    const chat = languageModelInstance(adapter.create(config, { fetch: fetchSpy }))
    await ask(chat)
    await ask(chat)
    await ask(languageModelInstance(adapter.create(config, { fetch: fetchSpy })))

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

  describe.each(['MiniMax-M4', 'MiniMax-M3.1-Flash'])('%s reasoning', (modelID) => {
    test.each(['off', 'minimal', 'low', 'medium', 'high', 'xhigh'] as const)(
      'sends a supported effort for %s',
      async (level) => {
        expect(await thinkingRequestBody('minimax', modelID, level)).toMatchObject({
          model: modelID,
          reasoning_effort: level === 'off' || level === 'minimal' ? 'low' : level
        })
      }
    )
  })

  describe.each(['off', 'minimal'] as const)('at %s thinking', (level) => {
    test.each([
      ['zai', 'glm-5.4', { thinking: { type: 'enabled' } }],
      ['zai', 'glm-5.3', { thinking: { type: 'enabled' } }],
      ['zai', 'glm-5.3-flash', { thinking: { type: 'enabled' } }],
      [
        'google',
        'gemini-4-neon',
        { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }
      ],
      [
        'google',
        'gemini-4-hydrogen',
        { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }
      ],
      [
        'google',
        'gemini-4-carbon',
        { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }
      ],
      ['openai', 'gpt-6.2-sol', { reasoning: { effort: 'low' } }],
      ['openai', 'gpt-6.3-astra', { reasoning: { effort: 'low' } }],
      // Saved before the list dropped them, they still send the lowest effort they accept.
      ['openai', 'gpt-6.2-astra', { reasoning: { effort: 'low' } }],
      ['openai', 'gpt-6.1-sol', { reasoning: { effort: 'low' } }],
      [
        'google',
        'gemini-4-argon',
        { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }
      ],
      [
        'google',
        'gemini-3.1-pro-preview',
        { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } }
      ]
    ] as const)('%s %s sends the lowest thinking it accepts', async (providerID, modelID, sent) => {
      expect(await thinkingRequestBody(providerID, modelID, level)).toMatchObject(sent)
    })
  })

  test('registers every direct provider without handling agent runtimes as models', () => {
    for (const provider of AI_PROVIDERS.filter((entry) => providerKind(entry.id) === 'api')) {
      expect(modelProviderAdapter(provider.id).create).toBeFunction()
    }
    expect(() => modelProviderAdapter('harness:pi')).toThrow('Harness agents')
    expect(() => modelProviderAdapter('acp:claude-code')).toThrow(
      'ACP providers and Harness agents do not use direct API models'
    )
  })

  test('sends a tool image to a Chat Completions endpoint in a user message after the tool result', async () => {
    let requestBody = ''
    const fetchSpy: FetchFunction = async (_input, init) => {
      requestBody = String(init?.body)
      throw new Error('stop')
    }
    const model = languageModelInstance(
      modelProviderAdapter('minimax').create(
        {
          providerID: 'minimax',
          apiKey: 'test-key',
          modelID: 'MiniMax-M3',
          customModelID: '',
          customBaseURL: '',
          customAPIType: 'completions'
        },
        { fetch: fetchSpy }
      )
    )
    if (model.specificationVersion !== 'v4') throw new Error('Expected a v4 model')
    await Promise.resolve(
      model.doGenerate({
        prompt: [
          { role: 'user', content: [{ type: 'text', text: 'Check the frame' }] },
          {
            role: 'assistant',
            content: [
              { type: 'tool-call', toolCallId: 'call-1', toolName: 'export_image', input: {} }
            ]
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call-1',
                toolName: 'export_image',
                output: {
                  type: 'content',
                  value: [
                    { type: 'text', text: '{"width":2}' },
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: 'iVBORw0KGgo=' }
                    }
                  ]
                }
              }
            ]
          }
        ]
      })
    ).catch(() => undefined)

    const body: unknown = JSON.parse(requestBody)
    expect(body).toMatchObject({
      messages: [
        { role: 'user' },
        { role: 'assistant' },
        {
          role: 'tool',
          tool_call_id: 'call-1',
          content: '{"width":2}\nThe images follow in the next user message.'
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Images from the export_image call call-1:' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }
          ]
        }
      ]
    })
  })

  test('sends WebP tool images only where the provider itself documents WebP input', () => {
    // An endpoint behind a compatible API, a router, or Cloud may not decode WebP.
    const documented = new Set<AIProviderID>(['anthropic', 'openai', 'google', 'deepseek'])
    for (const { id } of AI_PROVIDERS) {
      expect({ id, webp: providerTakesWebPImages(id) }).toEqual({ id, webp: documented.has(id) })
    }
    expect(providerTakesWebPImages('acp:claude-code')).toBe(false)
  })
})

describe('anthropic compatible adapter', () => {
  const config: ModelConfig = {
    providerID: 'anthropic',
    apiKey: 'test-key',
    modelID: 'claude-sonnet-4.6',
    customModelID: '',
    customBaseURL: '',
    customAPIType: 'completions'
  }

  async function capturedHeaders(): Promise<Record<string, string>> {
    let captured: Record<string, string> = {}
    const fetchSpy: FetchFunction = async (_input, init) => {
      captured = Object.fromEntries(new Headers(init?.headers).entries())
      throw new Error('stop')
    }

    const model = languageModelInstance(
      createAnthropicCompatibleAdapter().create(config, { fetch: fetchSpy })
    )
    await Promise.resolve(
      model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] })
    ).catch(() => undefined)

    return captured
  }

  test('opts into direct browser access so Anthropic returns CORS headers', async () => {
    // Anthropic omits Access-Control-Allow-Origin unless this header is sent, which makes the
    // web build fail with an opaque network error. See #436.
    expect(await capturedHeaders()).toHaveProperty(
      'anthropic-dangerous-direct-browser-access',
      'true'
    )
  })
})
