import { expect, test } from 'bun:test'

import { rebaseEdit } from '#core/specs/merge'

test('an edit made while another arrived is made again on it', () => {
  expect(rebaseEdit('Pay now', 'Please pay now', 'Pay now, today')).toBe('Please pay now, today')
  expect(rebaseEdit('Pay now', 'Pay now, today', 'Please pay now')).toBe('Please pay now, today')
  expect(rebaseEdit('Pay now', 'Pay now', 'Pay later')).toBe('Pay later')
  expect(rebaseEdit('Pay now', 'Pay later', 'Pay now')).toBe('Pay later')
})

test('separate changes on either side all stay', () => {
  expect(rebaseEdit('A B C D', 'A B2 C D', 'X B C Y')).toBe('X B2 C Y')
  expect(rebaseEdit('one two three', 'one 2 three', 'one two three four')).toBe('one 2 three four')
})

test('edits of the same words keep the one made here', () => {
  expect(rebaseEdit('Pay now', 'Pay soon', 'Pay later')).toBe('Pay soon')
})
