import { afterEach, describe, expect, test } from 'bun:test'

import { toast, toastDuration } from '@/app/shell/ui'

import { clearToasts } from '#tests/helpers/toasts'

function entryAt(index = 0) {
  const entry = toast.toasts.value[index]
  if (!entry) throw new Error(`Missing toast at index ${index}`)
  return entry
}

afterEach(() => {
  clearToasts()
})

describe('toast progress', () => {
  test('keeps a reported-progress toast open until progress clears', () => {
    const handle = toast.startProgress('Downloading OpenPencil 0.15.1')

    expect(entryAt().progress).toEqual({})
    expect(toastDuration(entryAt())).toBe(0)

    handle.update({ progress: { value: 5, max: 10 }, progressLabel: '50%' })
    expect(entryAt().progressLabel).toBe('50%')
    expect(toastDuration(entryAt())).toBe(0)

    handle.update({ progress: null, progressLabel: null })
    expect(entryAt().progress).toBeUndefined()
    expect(entryAt().progressLabel).toBeUndefined()
    expect(toastDuration(entryAt())).toBe(toast.TOAST_DURATION)
  })

  test('updates one toast in place instead of stacking every chunk', () => {
    const handle = toast.startProgress('Downloading OpenPencil 0.15.1')

    handle.update({ message: 'Downloading OpenPencil 0.15.1' })
    handle.update({ progressLabel: '42% · 9.6 MiB of 22.9 MiB' })

    expect(toast.toasts.value).toHaveLength(1)
    expect(entryAt().progressLabel).toBe('42% · 9.6 MiB of 22.9 MiB')
  })

  test('does not merge a repeated message into a progress toast', () => {
    const handle = toast.startProgress('Downloading OpenPencil 0.15.1')

    toast.info('Downloading OpenPencil 0.15.1')

    expect(toast.toasts.value).toHaveLength(2)
    expect(entryAt().progress).toEqual({})
    handle.dismiss()
    expect(toast.toasts.value).toHaveLength(1)
  })

  test('errors keep their longer duration only without reported progress', () => {
    toast.warning('Storage workspace is offline')
    expect(toastDuration(entryAt())).toBe(toast.TOAST_DURATION)

    toast.error('Could not save the document')
    expect(toastDuration(entryAt(1))).toBe(toast.ERROR_TOAST_DURATION)
  })

  test('keeps a save failure until the person dismisses it', () => {
    toast.error(
      'Could not save the document',
      { label: 'Retry save', run: () => undefined },
      { sticky: true }
    )

    expect(toastDuration(entryAt())).toBe(0)
    toast.remove(entryAt().id)
    expect(toast.toasts.value).toHaveLength(0)
  })

  test('keeps a sticky failure and its retry when newer messages arrive', () => {
    toast.error(
      'Could not save the document',
      { label: 'Retry save', run: () => undefined },
      { sticky: true }
    )
    for (let index = 0; index < 6; index += 1) toast.info(`Message ${index}`)

    const failure = toast.toasts.value.find(
      (entry) => entry.message === 'Could not save the document'
    )
    expect(failure?.sticky).toBe(true)
    expect(failure?.action?.label).toBe('Retry save')

    toast.error('Could not save the document')
    expect(failure?.action?.label).toBe('Retry save')
  })

  test('shows the newest message even when sticky failures fill the stack', () => {
    for (let index = 0; index < 5; index += 1)
      toast.error(`Document ${index} failed`, undefined, { sticky: true, separate: true })
    toast.info('Exported.')
    expect(toast.toasts.value.map((entry) => entry.message).at(-1)).toBe('Exported.')
    toast.info('Copied.')
    const messages = toast.toasts.value.map((entry) => entry.message)
    expect(messages.filter((message) => message.endsWith('failed'))).toHaveLength(5)
    expect(messages.at(-1)).toBe('Copied.')
    expect(messages).not.toContain('Exported.')
  })

  test('ignores updates to a toast that was trimmed away', () => {
    const dropped = toast.startProgress('First download')
    for (let index = 0; index < 5; index += 1) toast.info(`Message ${index}`)

    expect(toast.toasts.value.map((entry) => entry.message)).not.toContain('First download')

    dropped.update({ progressLabel: 'ignored' })

    expect(toast.toasts.value.map((entry) => entry.progressLabel)).not.toContain('ignored')
  })
})
