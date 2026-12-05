import { expect, test } from 'bun:test'

import { ref } from 'vue'

import { useProfileSignIn } from '@/app/ai/models/settings/profile-editor/sign-in'
import { serializeChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'

import { credential } from '#tests/helpers/ai/chatgpt'

test('the plan follows the sign-in in the key field', () => {
  const keyInput = ref('')
  const signIn = useProfileSignIn(keyInput)
  expect(signIn.plan.value).toBeUndefined()

  keyInput.value = serializeChatGPTCredential(credential({ plan: 'free' }))
  expect(signIn.plan.value).toBe('free')
})
