import { describe, expect, test } from 'bun:test'

import { assertPublishesOnLatest, LibraryRevisionConflictError } from '@open-pencil/core/library'

describe('assertPublishesOnLatest', () => {
  test('lets a publication build on the latest revision, or on none for a new library', () => {
    expect(() => assertPublishesOnLatest('r2', 'r2')).not.toThrow()
    expect(() => assertPublishesOnLatest(undefined, null)).not.toThrow()
  })

  test('refuses one built on a revision another publication replaced', () => {
    expect(() => assertPublishesOnLatest('r1', 'r2')).toThrow(LibraryRevisionConflictError)
    expect(() => assertPublishesOnLatest(undefined, 'r1')).toThrow(LibraryRevisionConflictError)
  })
})
