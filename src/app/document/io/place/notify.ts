import { PlacementDestinationError } from '@open-pencil/core'
import { errorMessage } from '@open-pencil/std/errors'

import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

export function reportPlacementFailure(name: string, error: unknown): void {
  console.error(`Failed to place ${name}:`, error)
  const messages = notificationMessages.get()
  const detail =
    error instanceof PlacementDestinationError
      ? messages.placementDestinationGone
      : errorMessage(error)
  toast.error(messages.openFileFailed({ name, error: detail }), undefined, { sticky: true })
}
