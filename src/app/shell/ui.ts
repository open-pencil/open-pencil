import { invoke } from '@tauri-apps/api/core'
import { useEventListener } from '@vueuse/core'
import { ref, toRaw } from 'vue'

import { RefusedEditError } from '@open-pencil/core'
import { errorMessage } from '@open-pencil/std/errors'

import { recordRuntimeError } from '@/app/diagnostics'
import { notificationMessages } from '@/app/i18n/notifications'
import { reportErrorAction } from '@/app/reports/state'
import { isTauri } from '@/app/tauri/env'
import type { ProgressAmount } from '@/components/ui/feedback/progress'
import type { ToastVariant } from '@/components/ui/feedback/toast'

export type { ToastVariant } from '@/components/ui/feedback/toast'

export interface ToastAction {
  label: string
  /** Gets the toast it was clicked on, for actions that close it once their work is done. */
  run: (toastId: number) => void
}

export interface Toast {
  id: number
  message: string
  variant: ToastVariant
  /** Number of times this message has been raised since it appeared. */
  count: number
  action?: ToastAction
  /** Present while a long-running operation behind this toast reports progress. */
  progress?: ProgressAmount
  /** Measurement text beside the progress bar, formatted by the producing domain. */
  progressLabel?: string
  /** Keeps the toast until the person dismisses it, for a failure they must act on. */
  sticky?: boolean
  /** Never merges with another toast, for one its owner removes or replaces by its ID. */
  separate?: boolean
}

export interface ToastPatch {
  message?: string
  /** `null` clears the bar, which resumes the toast's normal auto-dismissal. */
  progress?: ProgressAmount | null
  /** `null` removes the measurement line. */
  progressLabel?: string | null
}

/** Handle for a toast that a long-running operation updates until it finishes. */
export interface ToastHandle {
  update(patch: ToastPatch): void
  dismiss(): void
}

const TOAST_DURATION = 3000
// Errors stay long enough to read but always self-clean, so a
// stuck/repeating error source can't pile up over the canvas.
const ERROR_TOAST_DURATION = 10000
// Hard cap on stacked toasts. Older toasts drop off when a new one would
// exceed this. Belt-and-suspenders against any error source we missed.
const TOAST_STACK_LIMIT = 5

const toasts = ref<Toast[]>([])
let nextId = 0
let errorHandlersInitialized = false

/** Returns the toast's ID, which `remove` takes, also when it merged into a visible one. */
function push(
  message: string,
  variant: ToastVariant,
  action?: ToastAction,
  sticky = false,
  separate = false
): number {
  // Dedupe: if the same message+variant is already visible, increment
  // its repeat count instead of stacking a duplicate. Prevents the
  // cascade-on-every-frame failure mode where a single unhealthy
  // event source floods the viewport. Toasts driven by a progress handle
  // are addressed by that handle and must never absorb or merge messages.
  const existing = separate
    ? undefined
    : toasts.value.find(
        (t) => t.message === message && t.variant === variant && !t.progress && !t.separate
      )
  if (existing) {
    existing.count += 1
    if (action || !existing.sticky) existing.action = action
    if (sticky) existing.sticky = true
    return existing.id
  }
  const id = ++nextId
  toasts.value.push({ id, message, variant, count: 1, action, sticky, separate })
  trim()
  return id
}

function trim() {
  // A failure the person must act on stays until they dismiss it, even when newer messages
  // arrive; ordinary messages give way first, oldest first, but the newest always shows.
  while (toasts.value.length > TOAST_STACK_LIMIT) {
    const newest = toasts.value.length - 1
    const index = toasts.value.findIndex((entry, at) => !entry.sticky && at < newest)
    if (index === -1) return
    toasts.value.splice(index, 1)
  }
}

/** Toast-driven work keeps its toast open until progress clears or the work ends. */
export function toastDuration(entry: Toast): number {
  if (entry.progress || entry.sticky) return 0
  // A toast that offers an action stays long enough to reach it.
  return entry.variant === 'error' || entry.action ? ERROR_TOAST_DURATION : TOAST_DURATION
}

function startProgress(
  message: string,
  options: { variant?: ToastVariant; progress?: ProgressAmount; progressLabel?: string } = {}
): ToastHandle {
  const id = ++nextId
  toasts.value.push({
    id,
    message,
    variant: options.variant ?? 'default',
    count: 1,
    progress: options.progress ?? {},
    progressLabel: options.progressLabel
  })
  trim()
  return {
    update(patch) {
      // Resolve through the array so mutations land on the reactive proxy and
      // a toast that was trimmed or dismissed in the meantime is left alone.
      const entry = toasts.value.find((t) => t.id === id)
      if (!entry) return
      if (patch.message !== undefined) entry.message = patch.message
      if (patch.progress !== undefined) entry.progress = patch.progress ?? undefined
      if (patch.progressLabel !== undefined) entry.progressLabel = patch.progressLabel ?? undefined
    },
    dismiss() {
      remove(id)
    }
  }
}

function info(message: string, action?: ToastAction) {
  push(message, 'default', action)
}

function warning(message: string, action?: ToastAction, options?: { sticky?: boolean }): number {
  return push(message, 'warning', action, options?.sticky)
}

function error(
  message: string,
  action?: ToastAction,
  options?: { sticky?: boolean; separate?: boolean }
): number {
  return push(message, 'error', action, options?.sticky, options?.separate)
}

function remove(id: number) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

/**
 * Removes the toast once its action is done, unless a later message merged into it and brought
 * an action of its own, which stays on offer.
 */
function removeOffer(id: number, action: ToastAction) {
  toasts.value = toasts.value.filter((t) => t.id !== id || toRaw(t.action) !== action)
}

/** The message the Resize Observer specification gives its loop notice. */
const RESIZE_OBSERVER_LOOP = 'ResizeObserver loop completed with undelivered notifications.'

function setupGlobalErrorHandler() {
  if (errorHandlersInitialized) return
  errorHandlersInitialized = true

  // An edit the document refuses, as a read-only one's, does nothing, as in Figma.
  useEventListener(window, 'error', (e) => {
    if (e.error instanceof RefusedEditError) {
      e.preventDefault()
      return
    }
    // The browser's notice that resize observers deferred a change to the next frame, as a
    // window's size jumping does; it carries no error and nothing failed.
    if (e.error === null && e.message === RESIZE_OBSERVER_LOOP) return
    recordRuntimeError(e.error ?? e.message, 'window')
    error(
      e.message || notificationMessages.get().unexpectedError,
      reportErrorAction(e.error ?? e.message, 'window')
    )
  })
  useEventListener(window, 'unhandledrejection', (e) => {
    if (e.reason instanceof RefusedEditError) {
      e.preventDefault()
      return
    }
    recordRuntimeError(e.reason, 'rejection')
    const msg = errorMessage(e.reason)
    error(
      msg || notificationMessages.get().unexpectedError,
      reportErrorAction(e.reason, 'rejection')
    )
  })
}

export const toast = {
  info,
  warning,
  error,
  startProgress,
  remove,
  removeOffer,
  toasts,
  setupGlobalErrorHandler,
  TOAST_DURATION,
  ERROR_TOAST_DURATION
}

export async function openExternalLink(url: string) {
  if (isTauri()) {
    // An app command, so native tests can read the address instead of opening a browser.
    await invoke('open_external_url', { url })
  } else {
    // Without an opener, the page cannot navigate the editor's tab.
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}
