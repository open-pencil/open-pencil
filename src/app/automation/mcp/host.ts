import * as v from 'valibot'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

function loopbackHTTPOrigin(value: string): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' &&
      LOOPBACK_HOSTS.has(url.hostname) &&
      url.href === `${url.origin}/`
      ? url.origin
      : null
  } catch {
    return null
  }
}

const hostAutomationSchema = v.object({
  httpURL: v.string(),
  authToken: v.nullable(v.pipe(v.string(), v.minLength(16), v.maxLength(512)))
})

/** An opt-in from the local page serving this editor, set before the app starts. */
export function hostAutomation() {
  if (typeof window === 'undefined' || !loopbackHTTPOrigin(window.location?.origin)) return null
  const parsed = v.safeParse(hostAutomationSchema, window.__OPENPENCIL_HOST_AUTOMATION__)
  if (!parsed.success) return null
  const httpURL = loopbackHTTPOrigin(parsed.output.httpURL)
  return httpURL ? { httpURL, authToken: parsed.output.authToken } : null
}
