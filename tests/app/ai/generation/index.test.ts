import { describe, expect, test } from 'bun:test'

import { generatorsFor } from '@/app/ai/generation'

describe('generators for the Design model', () => {
  test("a ChatGPT model draws images through the person's plan, and no vectors", async () => {
    const generators = await generatorsFor({ id: 'chatgpt-connection', providerID: 'chatgpt' })
    expect(generators.image?.maxReferences).toBe(5)
    expect(generators.image?.aspectRatios).toContain('16:9')
    expect(generators.vector).toBeNull()
  })

  test('a provider without generation offers neither', async () => {
    expect(await generatorsFor({ id: 'anthropic-connection', providerID: 'anthropic' })).toEqual({
      image: null,
      vector: null
    })
  })
})
