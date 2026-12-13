import type { LibraryObjectStore } from '@/app/integrations/storage'

/**
 * A storage bucket in memory that answers conditional writes, as the S3 adapter does; with `fail`
 * set, every request fails as an unreachable bucket's does.
 */
export class MemoryObjects implements LibraryObjectStore {
  readonly values = new Map<string, Uint8Array>()
  readonly etags = new Map<string, string>()
  fail = false
  #version = 0

  #reach(): void {
    if (this.fail) throw new Error('offline')
  }

  async getObject(key: string) {
    this.#reach()
    return this.values.get(key) ?? null
  }

  async getObjectValue(key: string) {
    return { bytes: await this.getObject(key), etag: this.etags.get(key) ?? null }
  }

  async putObject(
    key: string,
    bytes: Uint8Array,
    _contentType?: string,
    options?: { ifMatch?: string; ifNoneMatch?: '*' }
  ) {
    this.#reach()
    const current = this.etags.get(key)
    if (options?.ifNoneMatch === '*' && current) throw new Error('revision conflict')
    if (options?.ifMatch && options.ifMatch !== current) throw new Error('revision conflict')
    this.values.set(key, new Uint8Array(bytes))
    this.#version += 1
    this.etags.set(key, `etag-${this.#version}`)
  }

  async listObjects(prefix: string) {
    this.#reach()
    return [...this.values]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({ key, size: value.byteLength, etag: null }))
  }
}
