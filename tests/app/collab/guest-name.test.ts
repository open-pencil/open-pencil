import { describe, expect, test } from 'bun:test'

import { generateGuestName } from '@/app/collab/guest-name'
import { useCollabIdentity } from '@/app/collab/identity'
import { siteProfile } from '@/app/settings/site-profile'

describe('guest names', () => {
  test('a verified site name follows sign-in and sign-out without replacing the guest name', () => {
    const identity = useCollabIdentity()
    const guest = identity.name.value
    try {
      siteProfile.value = { id: 'a', name: ' Alice ' }
      expect(identity.name.value).toBe('Alice')
      expect(identity.guest.name.value).toBe(guest)
      siteProfile.value = { id: 'b', name: 'Bob' }
      expect(identity.name.value).toBe('Bob')
    } finally {
      siteProfile.value = null
    }
    expect(identity.name.value).toBe(guest)
  })

  test('pairs a color with an animal', () => {
    expect(generateGuestName(() => 0)).toBe('Amber Badger')
    expect(generateGuestName((length) => length - 1)).toBe('Violet Wombat')
  })

  test('picks from the whole word lists', () => {
    expect(generateGuestName()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  })
})
