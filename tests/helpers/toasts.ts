import { toast } from '@/app/shell/ui'

/** Takes every toast off the app's shared list, so none a test raised reaches the next file. */
export function clearToasts(): void {
  for (const entry of toast.toasts.value) toast.remove(entry.id)
}
