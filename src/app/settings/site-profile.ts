import { shallowRef } from 'vue'

/** The verified account on the editor's own server. Never use a remembered, signed-out login. */
export const siteProfile = shallowRef<{ id: string; name: string } | null>(null)
