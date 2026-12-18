import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { MAX_SPEC_SOURCE_LENGTH } from '@open-pencil/scene-graph/specs'
import { repoPath } from '@open-pencil/test-support/paths'

import { isFigmaSpecPaste } from '@/app/editor/clipboard/paste/content'

const html = readFileSync(repoPath('tests/fixtures/clipboard/figma-spec.html'), 'utf8')
const text = readFileSync(repoPath('tests/fixtures/clipboard/figma-spec.md'), 'utf8')

test('blocks copied from a Figma Spec paste as a spec while a spec can hold their Markdown', () => {
  expect(isFigmaSpecPaste({ html, text })).toBe(true)
  expect(isFigmaSpecPaste({ html: '<p>Pay now</p>', text })).toBe(false)
  expect(isFigmaSpecPaste({ html, text: '  ' })).toBe(false)
  // A copy past a spec's length pastes as text, as it did before specs read Figma's copies.
  expect(isFigmaSpecPaste({ html, text: 'x'.repeat(MAX_SPEC_SOURCE_LENGTH + 1) })).toBe(false)
})
