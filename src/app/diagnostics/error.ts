import { RequestError } from '@agentclientprotocol/sdk/unstable'

import { isAbortError } from '@open-pencil/std/errors'

import { REDACTED, scrubDiagnosticText } from './scrub'

export type DiagnosticErrorInfo = {
  errorName: string
  errorCode: string | null
  retryable: boolean | null
}

function isRetryableError(error: unknown): boolean | null {
  if (!(error instanceof Error)) return null
  if (isAbortError(error)) return false
  if ('status' in error && typeof error.status === 'number') {
    return error.status === 408 || error.status === 429 || error.status >= 500
  }
  return null
}

export function describeDiagnosticError(error: unknown): DiagnosticErrorInfo {
  if (typeof error !== 'object' || error === null) {
    return { errorName: 'UnknownError', errorCode: null, retryable: null }
  }
  const value = 'code' in error ? error.code : null
  const code =
    typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
      ? String(value)
      : null
  return {
    errorName: error instanceof Error ? error.name || 'Error' : 'UnknownError',
    errorCode: code,
    retryable: isRetryableError(error)
  }
}

export type DiagnosticErrorDetails = DiagnosticErrorInfo & {
  message: string | null
  stack: string | null
}

const MAX_MESSAGE_LENGTH = 500
const MAX_STACK_LINES = 25
const MAX_STACK_LENGTH = 4000

/**
 * AI SDK and provider errors (`AI_APICallError`, `AI_InvalidPromptError`, …) and errors that
 * carry a response can quote prompts, responses, or request URLs in their message.
 */
export function mayQuoteContent(error: Error): boolean {
  return error.name.startsWith('AI_') || 'responseBody' in error || 'requestBodyValues' in error
}

function isNetworkFetchError(error: Error): boolean {
  return (
    error instanceof TypeError &&
    (error.message === 'fetch failed' ||
      error.message === 'Failed to fetch' ||
      error.message === 'Load failed')
  )
}

const STACK_FRAME_REGEXP = /^(?:at\s|[A-Za-z0-9_$.<>[\]()-]*@)/
const EVAL_FRAME_REGEXP =
  /<anonymous>:\d+:\d+|eval code|\beval\s*\(|^anonymous@|^[A-Za-z0-9_$.<>[\]()-]*@.*(?:\beval\b|\bFunction\b|<anonymous>)/

function isEvalScriptFrame(stack: string | undefined): boolean {
  if (!stack) return false
  // Check only the top frame so engine bugs reached from an eval script stay internal.
  const firstFrame = stack
    .split('\n')
    .map((line) => line.trim())
    .find((line) => STACK_FRAME_REGEXP.test(line))
  if (!firstFrame) return false
  return EVAL_FRAME_REGEXP.test(firstFrame)
}

/**
 * Errors the engine raises on its own bugs, such as `x.map is not a function`. Their messages
 * name code, not content, unlike the errors a tool throws on purpose, which quote its input.
 * Network fetch failures and errors originating in agent eval scripts are excluded.
 */
export function isInternalError(error: unknown): error is Error {
  if (!(
    error instanceof TypeError ||
    error instanceof ReferenceError ||
    error instanceof RangeError
  )) {
    return false
  }
  if (isNetworkFetchError(error)) return false
  if (isEvalScriptFrame(error.stack)) return false
  return true
}

/**
 * The metadata of `describeDiagnosticError`, plus the message and stack of a runtime failure,
 * scrubbed by `scrubDiagnosticText` and bounded in length.
 * A provider error keeps its stack but not its message, which can quote user content; V8 and
 * Bun repeat the message on the stack's first line, so it is removed there too. An ACP agent's
 * error answer keeps neither: its message is the agent's text, and its stack only the SDK's.
 */
export function diagnosticErrorDetails(error: unknown): DiagnosticErrorDetails {
  const info = describeDiagnosticError(error)
  if (!(error instanceof Error) || error instanceof RequestError) {
    return {
      ...info,
      message: typeof error === 'string' ? storedMessage(error) : null,
      stack: null
    }
  }
  if (!mayQuoteContent(error)) {
    return {
      ...info,
      message: storedMessage(error.message),
      stack: error.stack ? storedStack(error.stack) : null
    }
  }
  const stack = error.message ? error.stack?.replaceAll(error.message, REDACTED) : error.stack
  return { ...info, message: null, stack: stack ? storedStack(stack) : null }
}

function storedMessage(message: string): string | null {
  return scrubDiagnosticText(message).slice(0, MAX_MESSAGE_LENGTH) || null
}

function storedStack(stack: string): string {
  const lines = scrubDiagnosticText(stack).split('\n').slice(0, MAX_STACK_LINES)
  return lines.join('\n').slice(0, MAX_STACK_LENGTH)
}
