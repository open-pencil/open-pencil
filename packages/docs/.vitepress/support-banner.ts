import type { HeadConfig } from 'vitepress'

/** Where the site remembers that the reader closed the donation banner. */
export const SUPPORT_BANNER_STORAGE_KEY = 'open-pencil-docs:support-banner-dismissed'

/** Set on `<html>` once the banner is closed, which hides it and gives its height back. */
export const SUPPORT_BANNER_DISMISSED_CLASS = 'support-banner-dismissed'

/**
 * Hides a closed banner before the page first paints. Mounted components read storage only after
 * hydration, which would show the banner for a moment on every page a returning reader opens.
 */
export const supportBannerHead: HeadConfig = [
  'script',
  {},
  `try{if(localStorage.getItem(${JSON.stringify(SUPPORT_BANNER_STORAGE_KEY)})==='true')document.documentElement.classList.add(${JSON.stringify(SUPPORT_BANNER_DISMISSED_CLASS)})}catch{}`
]
