import { errorMessage } from '@open-pencil/std/errors'

import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

export function reportPlacementFailure(name: string, error: unknown): void {
  console.error(`Failed to place ${name}:`, error)
  const detail = errorMessage(error)
  toast.error(notificationMessages.get().openFileFailed({ name, error: detail }))
}
