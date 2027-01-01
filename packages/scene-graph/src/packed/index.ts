/**
 * Reads the layers the Rust crate packs (`packages/scene-graph/crate/src/packed.rs`), which
 * describes the format. Each piece adds to tables of the values the rows name, so one reader
 * takes every piece of a stream in order.
 */
export type PackedRow = Record<string, unknown>

/** What a word holds, in its top bits; none for the constants. */
const TAG_SHIFT = 29
const PAYLOAD = 2 ** TAG_SHIFT - 1
const TAG = { integer: 1, number: 2, string: 3, bytes: 4, value: 5, list: 6 } as const

const CONSTANTS: readonly unknown[] = [null, false, true]

/** The sizes a piece starts with, one word each. */
const HEADER_WORDS = 8
const WORD = Uint32Array.BYTES_PER_ELEMENT
const NUMBER = Float64Array.BYTES_PER_ELEMENT

interface Template {
  keys: readonly string[]
  row: PackedRow
}

/** Parts of an aligned piece, taken one after another. */
class Sections {
  private at = 0

  constructor(private readonly piece: Uint8Array<ArrayBuffer>) {}

  words(count: number): Uint32Array {
    return new Uint32Array(this.piece.buffer, this.take(count * WORD), count)
  }

  numbers(count: number): Float64Array {
    return new Float64Array(this.piece.buffer, this.take(count * NUMBER), count)
  }

  bytes(length: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.piece.buffer, this.take(length), length)
  }

  private take(length: number): number {
    const start = this.piece.byteOffset + this.at
    this.at += length
    return start
  }
}

export class PackedReader {
  private readonly numbers: number[] = []
  private readonly strings: string[] = []
  private readonly bytes: Uint8Array[] = []
  private readonly values: unknown[] = []
  /** Each shape's keys; the first shape has none. */
  private readonly shapes: Array<readonly string[]> = []
  private readonly templates: Template[] = []

  /**
   * The rows of the next piece, which starts on an 8-byte boundary of its buffer. Rows share the
   * lists and objects they repeat, which nothing may change.
   */
  read(piece: Uint8Array<ArrayBuffer>): PackedRow[] {
    const sections = new Sections(piece)
    const [rows, numbers, stringBytes, strings, byteStrings, shapes, values, templates] =
      sections.words(HEADER_WORDS)
    for (const number of sections.numbers(numbers)) this.numbers.push(number)
    const stringLengths = sections.words(strings)
    const byteLengths = sections.words(byteStrings)
    const shapeWords = sections.words(shapes)
    const valueWords = sections.words(values)
    const templateWords = sections.words(templates)
    const rowWords = sections.words(rows)
    // Decoded at once and cut, which is much faster than one by one.
    const text = new TextDecoder().decode(sections.bytes(stringBytes))
    let start = 0
    for (const length of stringLengths) this.strings.push(text.slice(start, (start += length)))
    for (const length of byteLengths) this.bytes.push(sections.bytes(length))
    this.addShapes(shapeWords)
    this.addValues(valueWords)
    this.addTemplates(templateWords)
    return this.rows(rowWords)
  }

  private addShapes(words: Uint32Array): void {
    for (let at = 0; at < words.length; at += 2) {
      const before = this.shapes.at(words[at])
      this.shapes.push(before ? [...before, this.strings[words[at + 1]]] : [])
    }
  }

  /** Lists and objects, each after the ones it holds. */
  private addValues(words: Uint32Array): void {
    let at = 0
    while (at < words.length) {
      const head = words[at++]
      const payload = head & PAYLOAD
      if (head >>> TAG_SHIFT === TAG.list) {
        const list: unknown[] = []
        for (const end = at + payload; at < end; at++) list.push(this.value(words[at]))
        this.values.push(list)
      } else {
        const keys = this.shapes[payload]
        this.values.push(this.object(keys, words, at))
        at += keys.length
      }
    }
  }

  private addTemplates(words: Uint32Array): void {
    let at = 0
    while (at < words.length) {
      const keys = this.shapes[words[at++] & PAYLOAD]
      this.templates.push({ keys, row: this.object(keys, words, at) })
      at += keys.length
    }
  }

  private rows(words: Uint32Array): PackedRow[] {
    const rows: PackedRow[] = []
    let at = 0
    while (at < words.length) {
      const { keys, row } = this.templates[words[at]]
      const own = { ...row }
      const end = at + 2 + words[at + 1] * 2
      for (at += 2; at < end; at += 2) own[keys[words[at]]] = this.value(words[at + 1])
      rows.push(own)
    }
    return rows
  }

  private object(keys: readonly string[], words: Uint32Array, start: number): PackedRow {
    const object: PackedRow = {}
    for (let at = 0; at < keys.length; at++) object[keys[at]] = this.value(words[start + at])
    return object
  }

  private value(word: number): unknown {
    const payload = word & PAYLOAD
    switch (word >>> TAG_SHIFT) {
      case TAG.integer:
        return payload
      case TAG.number:
        return this.numbers[payload]
      case TAG.string:
        return this.strings[payload]
      case TAG.bytes:
        return this.bytes[payload]
      case TAG.value:
        return this.values[payload]
      default:
        return CONSTANTS[payload]
    }
  }
}
