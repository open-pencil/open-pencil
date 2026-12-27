import { describe, expect, test } from 'bun:test'

import { messageDefaults } from '@open-pencil/vue/i18n'

import { PROMPT_SUGGESTIONS, promptSuggestionGroupsFor } from '@/app/ai/chat/suggestions/list'

describe('prompt suggestions', () => {
  test('a blank page offers only requests that start from nothing', () => {
    const offered = promptSuggestionGroupsFor('design', false).flatMap((group) => group.suggestions)
    expect(offered.length).toBeGreaterThan(0)
    expect(offered.some((suggestion) => 'edits' in suggestion)).toBe(false)
  })

  test('a page with layers offers the groups that work on them first', () => {
    const groups = promptSuggestionGroupsFor('design', true)
    const edits = groups.map((group) => group.suggestions.every((item) => 'edits' in item))
    const firstStart = edits.indexOf(false)
    expect(firstStart).toBeGreaterThan(0)
    expect(edits.slice(firstStart)).not.toContain(true)
    expect(groups.flatMap((group) => group.suggestions)).toHaveLength(
      PROMPT_SUGGESTIONS.filter((suggestion) => suggestion.kind === 'design').length
    )
  })

  test('a design is offered groups, and a board or a deck one list', () => {
    const design = promptSuggestionGroupsFor('design', false)
    expect(design.length).toBeGreaterThan(1)
    expect(design.every((group) => group.id !== null)).toBe(true)
    for (const kind of ['board', 'slides'] as const) {
      const [only, ...rest] = promptSuggestionGroupsFor(kind, false)
      expect(rest).toHaveLength(0)
      expect(only.id).toBeNull()
      expect(only.suggestions.every((suggestion) => suggestion.kind === kind)).toBe(true)
    }
  })

  test('every request and group has its messages, and no message is left without one', () => {
    const messages = messageDefaults['ai/suggestions']
    const requests = PROMPT_SUGGESTIONS.flatMap(({ id }) => [`${id}Title`, `${id}Prompt`])
    const groups = PROMPT_SUGGESTIONS.flatMap((suggestion) =>
      'group' in suggestion ? [`${suggestion.group}Group`] : []
    )
    expect(new Set(Object.keys(messages))).toEqual(
      new Set(['heading', 'allExamples', ...groups, ...requests])
    )
  })
})
