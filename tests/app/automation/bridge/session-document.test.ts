import { afterEach, describe, expect, test } from 'bun:test'

import {
  forgetSessionDocument,
  rememberSessionDocument,
  resumeSessionDocument,
  withSessionDocument
} from '@/app/automation/bridge/target'

const SESSIONS = ['old', 'new', 'other']
const worked = { documentId: 'closed-tab', documentName: 'Brand' }

afterEach(() => {
  for (const session of SESSIONS) forgetSessionDocument(session)
})

/** Whether `session` is bound to the document it worked on: its calls then name that document. */
function isBound(session: string): boolean {
  try {
    return withSessionDocument(session, {}).document_id === 'closed-tab'
  } catch (error) {
    // The test's document is no open tab, which is how the call says it found the binding.
    return error instanceof Error && error.message.includes('"Brand"')
  }
}

describe('the document of a session the server ended to make room', () => {
  test('a missing handoff never silently targets the active document', () => {
    resumeSessionDocument({ session: 'new', resumes: 'missing' })
    expect(() => withSessionDocument('new', {})).toThrow('document_id')
    expect(withSessionDocument('new', { document_id: 'chosen' })).toEqual({ document_id: 'chosen' })
    rememberSessionDocument('new', worked)
    resumeSessionDocument({ session: 'new', resumes: 'missing' })
    expect(isBound('new')).toBe(true)
  })

  test('goes to the session its client opens in its place', () => {
    rememberSessionDocument('old', worked)
    forgetSessionDocument('old', true)
    expect(isBound('old')).toBe(false)
    resumeSessionDocument({ session: 'new', resumes: 'old' })
    expect(isBound('new')).toBe(true)
    // It moves once: a second session cannot claim it.
    resumeSessionDocument({ session: 'other', resumes: 'old' })
    expect(isBound('other')).toBe(false)
  })

  test('goes to the replacement of a session the app never heard end', () => {
    // The server stopped, so no eviction reached the app, and its client opens another session.
    rememberSessionDocument('old', worked)
    resumeSessionDocument({ session: 'new', resumes: 'old' })
    expect(isBound('new')).toBe(true)
    expect(isBound('old')).toBe(false)
  })

  test('is not kept when the session ended for any other reason', () => {
    rememberSessionDocument('old', worked)
    forgetSessionDocument('old')
    resumeSessionDocument({ session: 'new', resumes: 'old' })
    expect(isBound('new')).toBe(false)
  })

  test('is not given to a session that resumes none', () => {
    rememberSessionDocument('old', worked)
    forgetSessionDocument('old', true)
    resumeSessionDocument({ session: 'new' })
    resumeSessionDocument({ session: 'new', resumes: 'unknown' })
    expect(isBound('new')).toBe(false)
  })
})
