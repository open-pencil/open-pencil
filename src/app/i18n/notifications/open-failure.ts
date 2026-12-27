import { FigFileTooLargeError } from '@open-pencil/core/io/formats/fig'
import { errorMessage } from '@open-pencil/std/errors'

import { notificationMessages } from '@/app/i18n/notifications'
import { formatStorageBytes } from '@/app/storage/format-bytes'

/** Why a file did not open, as the person reads it. */
export function openFailureMessage(error: unknown): string {
  if (!(error instanceof FigFileTooLargeError)) {
    return errorMessage(error)
  }
  const size = formatStorageBytes(error.size)
  return notificationMessages.get().fileTooLargeForMemory({ size })
}
