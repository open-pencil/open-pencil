import { expect, test } from 'bun:test'

import { CODEGEN_PROMPT } from '@open-pencil/core/tools'

import { skillCatalog } from '@/app/ai/skills/catalog'
import { enabledSkillsFrom } from '@/app/ai/skills/preferences'
import { BUILT_IN_SKILLS } from '@/app/ai/skills/sources/builtin'
import { createSkillTools } from '@/app/ai/skills/tools'

import { skillFixture } from '#tests/helpers/chat/skills'

const NO_PREFERENCES = { sources: {}, skills: {}, trustedFolders: {}, pickedSources: {} }

test('built-in skills follow the Agent Skills naming and description limits', () => {
  for (const skill of BUILT_IN_SKILLS) {
    expect(skill.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect(skill.name.length).toBeLessThanOrEqual(64)
    expect(skill.description.length).toBeLessThanOrEqual(1024)
    expect(skill.instructions.length).toBeGreaterThan(0)
  }
})

test('design-to-code is offered by default and loads the codegen guidelines', async () => {
  const offered = enabledSkillsFrom(BUILT_IN_SKILLS, NO_PREFERENCES)
  expect(skillCatalog(offered)).toContain('<name>design-to-code</name>')
  const tools = createSkillTools(() => offered)
  const loaded = await tools.load_skill.execute?.(
    { name: 'design-to-code' },
    { toolCallId: 'call', messages: [], context: {} }
  )
  expect(loaded).toEqual({ name: 'design-to-code', instructions: CODEGEN_PROMPT, files: [] })
})

test("a skill the user added under a built-in skill's name is used instead", () => {
  const own = skillFixture({ name: 'design-to-code', source: 'openpencil' })
  expect(enabledSkillsFrom([own, ...BUILT_IN_SKILLS], NO_PREFERENCES)).toEqual([own])
})

test('turning the built-in source off leaves its skills out', () => {
  const preferences = { ...NO_PREFERENCES, sources: { builtin: false } }
  expect(enabledSkillsFrom(BUILT_IN_SKILLS, preferences)).toEqual([])
})
