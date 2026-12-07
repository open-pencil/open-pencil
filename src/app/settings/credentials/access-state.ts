import { ref } from 'vue'

/** Invalidate the native access-state query after credential operations settle. */
export const nativeCredentialAccessRevision = ref(0)

export function invalidateNativeCredentialAccess(): void {
  nativeCredentialAccessRevision.value++
}

/**
 * Counts the times the person gave the native store access again, as from Settings → Retry. What
 * a refused read left unset reads again, once per recovery: the revision above changes after every
 * credential operation, reads included, so following it would never stop.
 */
export const nativeCredentialAccessRecovered = ref(0)

export function notifyNativeCredentialAccessRecovered(): void {
  nativeCredentialAccessRecovered.value++
}
