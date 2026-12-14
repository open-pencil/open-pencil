import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'

const uint32 = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff

// These passes index unvalidated records, not just decoded Kiwi GUIDs.
export const isGuid = (value) => value && uint32(value.sessionID) && uint32(value.localID)
export const slotGuidKey = (value) => (isGuid(value) ? guidToString(value) : null)
export const isSlotSentinel = (value) => Boolean(isGuid(value) && isUnsetGuid(value))
