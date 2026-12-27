import { FigFileTooLargeError } from '@open-pencil/core/io/formats/fig'
import { errorMessage } from '@open-pencil/std/errors'

import { notificationMessages } from '@/app/i18n/notifications'
import { formatStorageBytes } from '@/app/storage/format-bytes'

/** Why a file did not open, as the person reads it; `describe` words what has no message here. */
export function openFailureMessage(
  error: unknown,
  describe: (error: unknown) => string = errorMessage
): string {
  if (!(error instanceof FigFileTooLargeError)) {
    return describe(error)
  }
  const size = formatStorageBytes(error.size)
  return notificationMessages.get().fileTooLargeForMemory({ size })
}
