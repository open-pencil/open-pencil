import { describe, expect, test } from 'bun:test'

import { accountAuthenticationConfig } from '#cloud-tests/helpers/account-authentication'
import { unusedDatabase } from '#cloud-tests/helpers/auth'
import { createEnrollmentService } from '#cloud/server'
import { enrollmentOptions } from '#cloud/server/auth/enrollment'

function validateUserInfo(enrollmentMode: 'open' | 'approval' | 'closed') {
  const database = unusedDatabase()
  return enrollmentOptions(
    { ...accountAuthenticationConfig, enrollmentMode },
    database,
    createEnrollmentService(database),
    undefined,
    false
  ).user.validateUserInfo
}

const github = { method: 'oauth', oauth: { providerId: 'github' } } as const
const claimed = { email: 'owner@example.com', name: 'Owner', emailVerified: false }

describe('who may make an account', () => {
  test('no provider makes one under an address it has not verified, in any mode', () => {
    for (const mode of ['open', 'approval'] as const) {
      expect(
        validateUserInfo(mode)({ user: claimed, source: { ...github, action: 'create-user' } })
      ).toMatchObject({ error: 'email_not_verified' })
    }
  })

  test('a provider makes one under an address it verified', () => {
    expect(
      validateUserInfo('approval')({
        user: { ...claimed, emailVerified: true },
        source: { ...github, action: 'create-user' }
      })
    ).toBeUndefined()
  })

  test('a password account verifies its address by email before it signs in', () => {
    expect(
      validateUserInfo('approval')({
        user: claimed,
        source: { method: 'email-password', action: 'create-user' }
      })
    ).toBeUndefined()
  })

  test('a closed deployment makes none', () => {
    expect(
      validateUserInfo('closed')({
        user: { ...claimed, emailVerified: true },
        source: { ...github, action: 'create-user' }
      })
    ).toMatchObject({ error: 'enrollment_closed' })
  })
})
