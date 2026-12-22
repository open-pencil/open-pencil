import { afterEach, expect, test } from 'bun:test'

import { generateText } from 'ai'

import { createLanguageModel, MODEL_READ_TIMEOUT_MS } from '@/app/ai/models/language-model'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

test('lets a model on the desktop stay silent past the proxy default while it reads a prompt', async () => {
  const commands: { command: string; args: unknown }[] = []
  await mockTauriIPC((command, args) => {
    commands.push({ command, args })
    throw new Error('stop')
  })

  const model = await createLanguageModel({
    providerID: 'openai-compatible',
    apiKey: 'key',
    modelID: '',
    customModelID: 'local-model',
    customBaseURL: 'http://localhost:1234/v1',
    customAPIType: 'completions'
  })
  await generateText({ model, prompt: 'Hi', maxRetries: 0 }).catch(() => undefined)

  expect(commands[0]).toMatchObject({
    command: 'proxy_http_request',
    args: { request: { read_timeout_ms: MODEL_READ_TIMEOUT_MS } }
  })
})
