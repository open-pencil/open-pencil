import { computed, type ComputedRef } from 'vue'

import { appPreferences, updateRecoveryEnabled } from '@/app/settings/preferences/store'

export const recoveryEnabled: ComputedRef<boolean> = computed(
  () => appPreferences.value.recovery.enabled
)

export function setRecoveryEnabled(enabled: boolean): void {
  updateRecoveryEnabled(enabled)
}
