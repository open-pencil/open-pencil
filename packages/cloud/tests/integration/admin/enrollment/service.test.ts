import { describe, expect, test } from 'bun:test'

import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import {
  createEnrollmentService,
  createTransactionalEmailService,
  PostgresRateLimitStore
} from '#cloud/server'

import { maxOf } from '@open-pencil/std/arrays'

describe('Cloud enrollment integration', () => {
  test('deduplicates requests and applies audited reviews', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const enrollment = createEnrollmentService(runtime.database)
      await enrollment.request({ email: 'Person@Example.com', name: 'Person', reason: 'Design' })
      await enrollment.request({ email: 'person@example.com', name: 'Duplicate' })
      const [pending] = (await enrollment.list({ filter: 'pending' })).enrollments
      expect(pending).toMatchObject({
        email: 'person@example.com',
        name: 'Person',
        status: 'pending'
      })
      if (!pending) throw new Error('Expected pending enrollment')
      await runtime.database
        .insertInto('user')
        .values({
          id: '44444444-4444-4444-8444-444444444444',
          name: 'Person',
          email: 'person@example.com',
          emailVerified: true,
          image: null,
          role: 'user',
          banned: false
        })
        .execute()
      expect(
        await enrollment.review('admin-user', pending.id, 'approved', { note: 'Early access' })
      ).toMatchObject({
        status: 'approved',
        approvedUserId: '44444444-4444-4444-8444-444444444444',
        reviewedBy: 'admin-user',
        reviewNote: 'Early access'
      })
      expect(await enrollment.isApproved('44444444-4444-4444-8444-444444444444')).toBe(true)
      expect(await enrollment.statusForEmail('PERSON@example.com')).toBe('approved')
      expect(
        await runtime.database
          .selectFrom('adminAuditEvent')
          .select('action')
          .executeTakeFirstOrThrow()
      ).toEqual({ action: 'enrollment.approved' })
    } finally {
      await runtime.close()
    }
  })

  test('reopens rejected requests, enforces transitions, and enqueues review email', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const email = createTransactionalEmailService(runtime.database, {
        encryptionSecret: 'enrollment-test-secret-at-least-32-characters',
        from: 'cloud@example.com'
      })
      const enrollment = createEnrollmentService(runtime.database, {
        publicURL: 'https://cloud.example.com',
        adminRecipients: ['admin@example.com'],
        email
      })
      await enrollment.request({ email: 'person@example.com', name: 'Person', reason: 'Design' })
      let [record] = (await enrollment.list()).enrollments
      if (!record) throw new Error('Expected enrollment')
      expect(record.requestRevision).toBe(1)
      expect(
        await runtime.database
          .selectFrom('transactionalEmail')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .executeTakeFirstOrThrow()
      ).toEqual({ count: 2 })
      await enrollment.review('admin-user', record.id, 'rejected', {})
      await expect(enrollment.review('admin-user', record.id, 'revoked', {})).rejects.toThrow(
        'Enrollment cannot transition'
      )
      await enrollment.request({ email: 'person@example.com', reason: 'Try again' })
      ;[record] = (await enrollment.list()).enrollments
      expect(record).toMatchObject({ status: 'pending', requestRevision: 2, reason: 'Try again' })
      if (!record) throw new Error('Expected reopened enrollment')
      await enrollment.review('admin-user', record.id, 'approved', {})
      expect(
        await runtime.database
          .selectFrom('transactionalEmail')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .executeTakeFirstOrThrow()
      ).toEqual({ count: 6 })
    } finally {
      await runtime.close()
    }
  })

  test('persists atomic rate limits without storing raw keys', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const store = new PostgresRateLimitStore(runtime.database, 'secret', 'enrollment-email', {
        windowMs: 60_000
      })
      const results = await Promise.all(
        Array.from({ length: 20 }, () => store.increment('person@example.com'))
      )
      expect(maxOf(results.map((result) => result.totalHits))).toBe(20)
      expect(
        await runtime.database
          .selectFrom('apiRateLimit')
          .select(['keyHash', 'requestCount'])
          .executeTakeFirstOrThrow()
      ).toMatchObject({
        requestCount: 20,
        keyHash: expect.not.stringContaining('person@example.com')
      })
    } finally {
      await runtime.close()
    }
  })

  test('refuses to decide a request another administrator decided meanwhile', async () => {
    const runtime = await createCloudTestDatabase()
    try {
      const service = createEnrollmentService(runtime.database, {
        publicURL: 'https://cloud.example.com',
        adminRecipients: []
      })
      await service.request({ email: 'linus@example.com', name: 'Linus' })
      const [request] = (await service.list({ search: 'linus' })).enrollments
      if (!request) throw new Error('Expected the request')
      await service.review('admin-user', request.id, 'rejected', {})

      // This reviewer still saw it waiting.
      await expect(
        service.review('admin-user', request.id, 'approved', { expectedStatus: 'pending' })
      ).rejects.toMatchObject({ code: 'invalid_enrollment_transition' })
      expect(await service.statusForEmail('linus@example.com')).toBe('rejected')
    } finally {
      await runtime.close()
    }
  })
})
