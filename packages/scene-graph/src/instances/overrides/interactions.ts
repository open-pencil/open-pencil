import type { InstanceOverrideField } from './index'

const INTERACTION_OVERRIDE_PREFIX = 'interactions/'

/**
 * The override field that claims one interaction of a layer (`InteractionClaim`): the one the
 * instance shows under that id, what it changes about its component's, or null for one it removes.
 */
export function interactionOverrideField(id: string): InstanceOverrideField {
  return `${INTERACTION_OVERRIDE_PREFIX}${id}`
}

export function overriddenInteractionId(field: InstanceOverrideField): string | undefined {
  return field.startsWith(INTERACTION_OVERRIDE_PREFIX)
    ? field.slice(INTERACTION_OVERRIDE_PREFIX.length)
    : undefined
}
