import { afterEach, expect, test } from 'bun:test'

import { ref } from 'vue'

import { CORE_TOOLS } from '@open-pencil/core/tools'
import { expectDefined } from '@open-pencil/test-support/assert'

import { configurableAITools, isAIToolEnabled } from '@/app/ai/tools/catalog'
import { aiToolOverrides, disabledAITools } from '@/app/ai/tools/preferences'
import { useToolAccess } from '@/app/automation/tool-access/settings/list'

const original = aiToolOverrides.value

afterEach(() => {
  aiToolOverrides.value = original
})

test('generate_image_with_chatgpt stays off until the person turns it on', () => {
  expect(isAIToolEnabled('generate_image_with_chatgpt', {})).toBe(false)
  expect(
    isAIToolEnabled('generate_image_with_chatgpt', { generate_image_with_chatgpt: true })
  ).toBe(true)
  // The other Core tools keep their default.
  const other = expectDefined(
    CORE_TOOLS.find((tool) => tool.name !== 'generate_image_with_chatgpt')
  )
  expect(isAIToolEnabled(other.name, {})).toBe(true)
})

test('changing another tool in Tool access keeps the generate_image_with_chatgpt choice', () => {
  const page = useToolAccess(ref(configurableAITools), disabledAITools)

  aiToolOverrides.value = { generate_image_with_chatgpt: true }
  page.setToolEnabled('find_nodes', false)
  expect(isAIToolEnabled('generate_image_with_chatgpt', aiToolOverrides.value)).toBe(true)

  aiToolOverrides.value = {}
  page.setToolEnabled('find_nodes', true)
  expect(isAIToolEnabled('generate_image_with_chatgpt', aiToolOverrides.value)).toBe(false)
})
