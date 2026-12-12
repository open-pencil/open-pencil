type NavigatorIdentity = Pick<Navigator, 'platform' | 'userAgent'>

/**
 * Whether the page runs in WebKitGTK: the Linux desktop app's webview, and Epiphany.
 * It scrolls with its own wheel deltas and sizes image cursors in screen pixels.
 */
export function isWebKitGTK(
  identity: NavigatorIdentity | undefined = typeof navigator === 'undefined' ? undefined : navigator
): boolean {
  if (!identity) return false
  const { platform, userAgent } = identity
  return (
    /Linux/.test(platform) && /AppleWebKit\//.test(userAgent) && !/Chrom(?:e|ium)\//.test(userAgent)
  )
}
