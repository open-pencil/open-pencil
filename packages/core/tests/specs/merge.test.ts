import { expect, test } from 'bun:test'

import { rebaseEdit } from '#core/specs/merge'

test('an edit made while another arrived is made again on it', () => {
  expect(rebaseEdit('Pay now', 'Please pay now', 'Pay now, today')).toBe('Please pay now, today')
  expect(rebaseEdit('Pay now', 'Pay now, today', 'Please pay now')).toBe('Please pay now, today')
  expect(rebaseEdit('Pay now', 'Pay now', 'Pay later')).toBe('Pay later')
  expect(rebaseEdit('Pay now', 'Pay later', 'Pay now')).toBe('Pay later')
})

test('edits of the same words keep the one made here', () => {
  expect(rebaseEdit('Pay now', 'Pay soon', 'Pay later')).toBe('Pay soon')
})
