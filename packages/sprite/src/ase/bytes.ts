import { SpriteFileError } from '#sprite/errors'

const utf8Decoder = new TextDecoder('utf-8', { fatal: false })
const utf8Encoder = new TextEncoder()

/** Reads the format's little-endian values, failing on any read past the end. */
export class ByteReader {
  private readonly view: DataView
  offset: number

  constructor(
    readonly bytes: Uint8Array,
    offset = 0
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.offset = offset
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset
  }

  private take(size: number): number {
    if (size < 0 || this.offset + size > this.bytes.byteLength) {
      throw new SpriteFileError(`Unexpected end of file at byte ${this.offset}`)
    }
    const at = this.offset
    this.offset += size
    return at
  }

  byte(): number {
    return this.view.getUint8(this.take(1))
  }

  word(): number {
    return this.view.getUint16(this.take(2), true)
  }

  short(): number {
    return this.view.getInt16(this.take(2), true)
  }

  dword(): number {
    return this.view.getUint32(this.take(4), true)
  }

  long(): number {
    return this.view.getInt32(this.take(4), true)
  }

  /** A view of the next `size` bytes, not a copy. */
  subarray(size: number): Uint8Array {
    const at = this.take(size)
    return this.bytes.subarray(at, at + size)
  }

  /** A copy of the next `size` bytes, so the result outlives the file's buffer. */
  copy(size: number): Uint8Array {
    return this.subarray(size).slice()
  }

  skip(size: number): void {
    this.take(size)
  }

  string(): string {
    return utf8Decoder.decode(this.subarray(this.word()))
  }
}

/** Builds the format's little-endian values in a growing buffer. */
export class ByteWriter {
  private buffer = new Uint8Array(1024)
  private view = new DataView(this.buffer.buffer)
  length = 0

  /**
   * Makes room for `size` more bytes and returns where they start. Growing replaces `buffer` and
   * `view`, so every write reserves before it reads either.
   */
  private reserve(size: number): number {
    const needed = this.length + size
    if (needed > this.buffer.byteLength) {
      let capacity = this.buffer.byteLength * 2
      while (capacity < needed) capacity *= 2
      const grown = new Uint8Array(capacity)
      grown.set(this.buffer.subarray(0, this.length))
      this.buffer = grown
      this.view = new DataView(grown.buffer)
    }
    const at = this.length
    this.length = needed
    return at
  }

  byte(value: number): void {
    const at = this.reserve(1)
    this.view.setUint8(at, value)
  }

  word(value: number): void {
    const at = this.reserve(2)
    this.view.setUint16(at, value, true)
  }

  short(value: number): void {
    const at = this.reserve(2)
    this.view.setInt16(at, value, true)
  }

  dword(value: number): void {
    const at = this.reserve(4)
    this.view.setUint32(at, value, true)
  }

  long(value: number): void {
    const at = this.reserve(4)
    this.view.setInt32(at, value, true)
  }

  bytes(value: Uint8Array): void {
    const at = this.reserve(value.byteLength)
    this.buffer.set(value, at)
  }

  zeros(count: number): void {
    this.reserve(count)
    this.buffer.fill(0, this.length - count, this.length)
  }

  string(value: string): void {
    const encoded = utf8Encoder.encode(value)
    if (encoded.byteLength > 0xffff) throw new SpriteFileError(`String too long: ${value}`)
    this.word(encoded.byteLength)
    this.bytes(encoded)
  }

  /** Overwrites a DWORD already written, such as a size known only once its contents are. */
  patchDword(at: number, value: number): void {
    this.view.setUint32(at, value, true)
  }

  result(): Uint8Array<ArrayBuffer> {
    return this.buffer.slice(0, this.length)
  }
}
