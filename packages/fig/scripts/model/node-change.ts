// The generated `NodeChange`: its inline fields, the sorted list of the rest, and accessors.
import type { Definition, Field } from '@open-pencil/kiwi/schema-runtime'

import { identifier, pascal, ROOT, snake } from './names'

/**
 * The `NodeChange` fields every record sets, as Figma writes them; measured on Material 3, each is
 * on every one of its 155,075 layers. They stay inline. A layer sets about 26 of the ~630 fields,
 * so the rest live in a list of the ones a record sets, sorted by field, instead of ~600 empty
 * slots; records shrink from 7.8 KB to a few hundred bytes.
 */
const INLINE = new Set([
  'guid',
  'guidTag',
  'phase',
  'type',
  'name',
  'visible',
  'opacity',
  'transform',
  'size',
  'parentIndex',
  'strokeWeight',
  'strokeAlign',
  'strokeJoin'
])

/** A sparse value's payload past this many bytes is boxed, so one large type does not widen all. */
const SPARSE_INLINE_BYTES = 24

const PRIMITIVE_BYTES: Record<string, number> = {
  bool: 1,
  byte: 1,
  int: 4,
  uint: 4,
  float: 8,
  string: 24,
  int64: 8,
  uint64: 8
}

/** A `NodeChange` field as the generated record keeps it. */
interface Entry {
  field: Field
  /** The Rust identifier, `r#type` for a keyword. */
  member: string
  /** The identifier without `r#`, for the accessors' names. */
  plain: string
  variant: string
  type: string
  inline: boolean
  /** A listed value whose payload is boxed, so one large type does not widen every value. */
  boxed: boolean
}

/** Lines added one at a time: spreading thousands of lines into one call can overflow the stack. */
function appendTo(lines: string[], more: readonly string[]): void {
  for (const line of more) lines.push(line)
}

/** Fails where two fields' accessors, or an accessor and a record method, share a name. */
function checkAccessorNames(all: readonly Entry[]): void {
  const methods = new Map<string, string>()
  for (const entry of all)
    for (const method of [
      entry.plain,
      `${entry.plain}_mut`,
      `set_${entry.plain}`,
      `take_${entry.plain}`
    ]) {
      const owner = methods.get(method)
      if (owner)
        throw new Error(`${ROOT} accessor ${method} names both ${owner} and ${entry.field.name}`)
      methods.set(method, entry.field.name)
    }
  for (const reserved of [
    'has',
    'clear',
    'take',
    'copy_from',
    'same',
    'is_empty',
    'retain',
    'overlay',
    'find',
    'put',
    'remove',
    'sparse',
    'values',
    'values_mut',
    'unlist'
  ])
    if (methods.has(reserved)) throw new Error(`${ROOT} accessor ${reserved} is a method name`)
}

/** A field's `x`, `x_mut`, `set_x`, and `take_x`. */
function accessors({ member, plain, variant, type, inline, boxed, field }: Entry): string[] {
  // The value a caller sees: a message without its box, a number or flag by value.
  const message = type.startsWith('Box<')
  const value = message ? type.slice(4, -1) : type
  const stored = message || boxed
  const copied = !field.isArray && (field.type ?? '') in PRIMITIVE_BYTES && field.type !== 'string'
  const shown = stored ? '.map(|value| &**value)' : ''
  const shownMut = stored ? '.map(|value| &mut **value)' : ''
  const read = copied ? `Option<${value}>` : `Option<&${value}>`
  const reading = `${shown}${copied ? '.copied()' : ''}`
  const wrap = stored ? 'Box::new(value)' : 'value'
  const unwrap = stored ? '*value' : 'value'
  const doc = `    /// \`${field.name}\`.`
  if (inline)
    return [
      doc,
      `    pub fn ${member}(&self) -> ${read} { self.${member}.as_ref()${reading} }`,
      `    pub fn ${plain}_mut(&mut self) -> Option<&mut ${value}> { self.${member}.as_mut()${shownMut} }`,
      `    pub fn set_${plain}(&mut self, value: Option<${value}>) { self.${member} = value.map(|value| ${wrap}); }`,
      `    pub fn take_${plain}(&mut self) -> Option<${value}> { self.${member}.take().map(|value| ${unwrap}) }`,
      ''
    ]
  return [
    doc,
    `    pub fn ${member}(&self) -> ${read} {`,
    `        match self.sparse(NodeField::${variant}) { Some(NodeValue::${variant}(value)) => Some(value), _ => None }${reading}`,
    '    }',
    `    pub fn ${plain}_mut(&mut self) -> Option<&mut ${value}> {`,
    `        match self.find(NodeField::${variant}) {`,
    `            Ok(at) => match &mut self.sparse[at] { NodeValue::${variant}(value) => Some(value), _ => None },`,
    '            Err(_) => None,',
    `        }${shownMut}`,
    '    }',
    `    pub fn set_${plain}(&mut self, value: Option<${value}>) {`,
    `        self.put(NodeField::${variant}, value.map(|value| NodeValue::${variant}(${wrap})));`,
    '    }',
    `    pub fn take_${plain}(&mut self) -> Option<${value}> {`,
    `        match self.remove(NodeField::${variant}) { Some(NodeValue::${variant}(value)) => Some(${unwrap}), _ => None }`,
    '    }',
    ''
  ]
}

export function nodeChange(
  root: Definition,
  typeOf: (field: Field, optional: boolean) => string,
  definitions: readonly Definition[]
): string[] {
  const byName = new Map(definitions.map((definition) => [definition.name, definition]))
  /** About how many bytes a field's value takes in place, to decide what a sparse value boxes. */
  const bytesOf = (field: Field): number => {
    if (field.isArray) return 24
    const name = field.type ?? ''
    if (name in PRIMITIVE_BYTES) return PRIMITIVE_BYTES[name]
    const definition = byName.get(name)
    if (!definition || definition.kind === 'MESSAGE') return 8
    if (definition.kind === 'ENUM') return 16
    return definition.fields.reduce((sum, inner) => sum + bytesOf(inner), 0)
  }
  for (const name of INLINE)
    if (!root.fields.some((field) => field.name === name))
      throw new Error(`${ROOT} has no field ${name} to keep inline`)
  const all: Entry[] = root.fields.map((field) => {
    const member = identifier(field.name)
    const plain = member.replace(/^r#/, '')
    return {
      field,
      member,
      plain,
      variant: pascal(snake(field.name)),
      type: typeOf(field, false),
      inline: INLINE.has(field.name),
      boxed: !INLINE.has(field.name) && bytesOf(field) > SPARSE_INLINE_BYTES
    }
  })
  const inline = all.filter((entry) => entry.inline)
  const sparse = all.filter((entry) => !entry.inline)
  checkAccessorNames(all)
  const lines: string[] = [
    `/// A value of a \`${ROOT}\` field kept outside its inline fields.`,
    '#[derive(Debug, Clone, PartialEq)]',
    'pub enum NodeValue {',
    ...sparse.map(
      ({ variant, type, boxed }) => `    ${variant}(${boxed ? `Box<${type}>` : type}),`
    ),
    '}',
    '',
    'impl NodeValue {',
    '    /// The field the value is for.',
    '    pub fn field(&self) -> NodeField {',
    '        match self {',
    ...sparse.map(({ variant }) => `            Self::${variant}(_) => NodeField::${variant},`),
    '        }',
    '    }',
    '}',
    '',
    '#[derive(Debug, Clone, Default, PartialEq)]',
    `pub struct ${ROOT} {`,
    ...inline.map(({ member, type }) => `    ${member}: Option<${type}>,`),
    '    /// The other fields the record sets, sorted by field.',
    '    sparse: Vec<NodeValue>,',
    '}',
    '',
    `impl ${ROOT} {`,
    '    fn find(&self, field: NodeField) -> Result<usize, usize> {',
    '        self.sparse.binary_search_by(|value| value.field().cmp(&field))',
    '    }',
    '',
    '    fn put(&mut self, field: NodeField, value: Option<NodeValue>) {',
    '        match (self.find(field), value) {',
    '            (Ok(at), Some(value)) => self.sparse[at] = value,',
    '            (Ok(at), None) => {',
    '                self.sparse.remove(at);',
    '            }',
    '            (Err(at), Some(value)) => self.sparse.insert(at, value),',
    '            (Err(_), None) => {}',
    '        }',
    '    }',
    '',
    '    fn remove(&mut self, field: NodeField) -> Option<NodeValue> {',
    '        self.find(field).ok().map(|at| self.sparse.remove(at))',
    '    }',
    '',
    '    /// Drops every listed value for a field, sorted or not, as a later null does.',
    '    fn unlist(&mut self, field: NodeField) {',
    '        self.sparse.retain(|value| value.field() != field);',
    '    }',
    '',
    '    fn sparse(&self, field: NodeField) -> Option<&NodeValue> {',
    '        self.find(field).ok().map(|at| &self.sparse[at])',
    '    }',
    '',
    '    /// The values the record sets outside its inline fields, by field.',
    "    pub fn values(&self) -> core::slice::Iter<'_, NodeValue> {",
    '        self.sparse.iter()',
    '    }',
    '',
    "    /// `values`, to change in place; crate-only, since replacing a value with another field's",
    '    /// would leave the list with two values for one field.',
    "    pub(crate) fn values_mut(&mut self) -> core::slice::IterMut<'_, NodeValue> {",
    '        self.sparse.iter_mut()',
    '    }',
    ''
  ]
  for (const entry of all) appendTo(lines, accessors(entry))
  appendTo(lines, [
    "    /// Sets every field `other` sets to `other`'s value.",
    '    pub fn overlay(&mut self, other: Self) {',
    ...inline.map(
      ({ member }) => `        if other.${member}.is_some() { self.${member} = other.${member}; }`
    ),
    '        for value in other.sparse {',
    '            self.put(value.field(), Some(value));',
    '        }',
    '    }',
    '',
    '    /// Every field, in schema order.',
    `    pub const FIELDS: [NodeField; ${all.length}] = [`,
    ...all.map(({ variant }) => `        NodeField::${variant},`),
    '    ];',
    '',
    '    /// Whether the record sets a field.',
    '    pub fn has(&self, field: NodeField) -> bool {',
    '        match field {',
    ...inline.map(
      ({ variant, member }) => `            NodeField::${variant} => self.${member}.is_some(),`
    ),
    '            _ => self.find(field).is_ok(),',
    '        }',
    '    }',
    '',
    '    /// Leaves a field out.',
    '    pub fn clear(&mut self, field: NodeField) {',
    '        match field {',
    ...inline.map(
      ({ variant, member }) => `            NodeField::${variant} => self.${member} = None,`
    ),
    '            _ => {',
    '                self.remove(field);',
    '            }',
    '        }',
    '    }',
    '',
    '    /// Moves a field from `other` into this record, where `other` sets it.',
    '    pub fn take(&mut self, other: &mut Self, field: NodeField) {',
    '        match field {',
    ...inline.map(
      ({ variant, member }) =>
        `            NodeField::${variant} => if other.${member}.is_some() { self.${member} = other.${member}.take() },`
    ),
    '            _ => {',
    '                if let Some(value) = other.remove(field) {',
    '                    self.put(field, Some(value));',
    '                }',
    '            }',
    '        }',
    '    }',
    '',
    "    /// Sets a field to `other`'s value, or leaves it out where `other` does.",
    '    pub fn copy_from(&mut self, other: &Self, field: NodeField) {',
    '        match field {',
    ...inline.map(
      ({ variant, member }) =>
        `            NodeField::${variant} => self.${member} = other.${member}.clone(),`
    ),
    '            _ => self.put(field, other.sparse(field).cloned()),',
    '        }',
    '    }',
    '',
    '    /// Whether both records have the same value for a field, or both leave it out.',
    '    pub fn same(&self, other: &Self, field: NodeField) -> bool {',
    '        match field {',
    ...inline.map(
      ({ variant, member }) =>
        `            NodeField::${variant} => self.${member} == other.${member},`
    ),
    '            _ => self.sparse(field) == other.sparse(field),',
    '        }',
    '    }',
    '',
    '    /// Whether the record sets no field.',
    '    pub fn is_empty(&self) -> bool {',
    `        ${inline.map(({ member }) => `self.${member}.is_none()`).join(' && ')} && self.sparse.is_empty()`,
    '    }',
    '',
    '    /// Leaves out every field `keep` rejects.',
    '    pub fn retain(&mut self, keep: impl Fn(NodeField) -> bool) {',
    ...inline.map(
      ({ variant, member }) => `        if !keep(NodeField::${variant}) { self.${member} = None; }`
    ),
    '        self.sparse.retain(|value| keep(value.field()));',
    '    }',
    '}',
    '',
    `impl Serialize for ${ROOT} {`,
    '    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {',
    '        use serde::ser::SerializeMap;',
    '        let mut map = serializer.serialize_map(None)?;',
    ...inline.map(
      ({ member, field }) =>
        `        if let Some(value) = &self.${member} { map.serialize_entry("${field.name}", value)?; }`
    ),
    '        for value in &self.sparse {',
    '            match value {',
    ...sparse.map(
      ({ variant, field }) =>
        `                NodeValue::${variant}(value) => map.serialize_entry("${field.name}", value)?,`
    ),
    '            }',
    '        }',
    '        map.end()',
    '    }',
    '}',
    '',
    `impl<'a> Deserialize<'a> for ${ROOT} {`,
    "    fn deserialize<D: Deserializer<'a>>(deserializer: D) -> Result<Self, D::Error> {",
    '        struct Visit;',
    "        impl<'a> serde::de::Visitor<'a> for Visit {",
    `            type Value = ${ROOT};`,
    '            fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {',
    `                formatter.write_str("a ${ROOT}")`,
    '            }',
    "            fn visit_map<M: serde::de::MapAccess<'a>>(self, mut map: M) -> Result<Self::Value, M::Error> {",
    `                let mut node = ${ROOT}::default();`,
    "                while let Some(key) = map.next_key::<Name<'a>>()? {",
    '                    match key.0.as_ref() {',
    // An explicit null reads as the field left out, as a derived `Option` field reads it.
    ...all.map(({ member, variant, field, type, inline: isInline, boxed }) =>
      isInline
        ? `                        "${field.name}" => node.${member} = map.next_value()?,`
        : `                        "${field.name}" => match map.next_value::<Option<${type}>>()? { Some(value) => node.sparse.push(NodeValue::${variant}(${boxed ? 'Box::new(value)' : 'value'})), None => node.unlist(NodeField::${variant}) },`
    ),
    '                        _ => {',
    '                            map.next_value::<serde::de::IgnoredAny>()?;',
    '                        }',
    '                    }',
    '                }',
    '                // A file writes fields in its own order; a later value for a field wins.',
    '                if !node.sparse.is_sorted_by_key(NodeValue::field) {',
    '                    node.sparse.sort_by_key(NodeValue::field);',
    '                }',
    '                if node.sparse.windows(2).any(|pair| pair[0].field() == pair[1].field()) {',
    '                    let mut deduplicated: Vec<NodeValue> = Vec::with_capacity(node.sparse.len());',
    '                    for value in node.sparse.drain(..) {',
    '                        match deduplicated.last_mut() {',
    '                            Some(last) if last.field() == value.field() => *last = value,',
    '                            _ => deduplicated.push(value),',
    '                        }',
    '                    }',
    '                    node.sparse = deduplicated;',
    '                }',
    '                Ok(node)',
    '            }',
    '        }',
    `        deserializer.deserialize_struct("${ROOT}", &[], Visit)`,
    '    }',
    '}',
    ''
  ])
  return lines
}
