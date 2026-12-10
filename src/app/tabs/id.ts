import { randomHex } from '@open-pencil/std/random'

const PAGE_LOAD_TOKEN_BYTES = 3
const TAB_ID_PATTERN = /^tab-([0-9a-f]+)-\d+$/

export interface TabIds {
  next: () => string
  isFromAnotherPageLoad: (id: string) => boolean
}

export function createTabIds(pageLoadToken = randomHex(PAGE_LOAD_TOKEN_BYTES)): TabIds {
  let nextNumber = 1
  return {
    next: () => `tab-${pageLoadToken}-${nextNumber++}`,
    isFromAnotherPageLoad: (id) => {
      const token = TAB_ID_PATTERN.exec(id)?.[1]
      return token !== undefined && token !== pageLoadToken
    }
  }
}

const pageLoadTabIds = createTabIds()

export const generateTabId = pageLoadTabIds.next
export const isTabIdFromAnotherPageLoad = pageLoadTabIds.isFromAnotherPageLoad
