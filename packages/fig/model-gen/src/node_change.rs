//! The generated `NodeChange`: the fields every record sets inline, the rest in a list of the
//! values a record sets sorted by field, and an accessor set per field.

use std::collections::{HashMap, HashSet};

use proc_macro2::{Ident, TokenStream};
use quote::quote;

use crate::names::{ROOT, ident, member, pascal, plain, snake};
use crate::records::{Types, doc, parse_type};
use crate::schema::{Definition, Field, Kind};

/// The `NodeChange` fields every record sets, as Figma writes them; measured on Material 3, each
/// is on every one of its 155,075 layers. They stay inline. A layer sets about 26 of the ~630
/// fields, so the rest live in a list of the ones a record sets, sorted by field, instead of ~600
/// empty slots; records shrink from 7.8 KB to a few hundred bytes.
const INLINE: &[&str] = &[
    "guid",
    "guidTag",
    "phase",
    "type",
    "name",
    "visible",
    "opacity",
    "transform",
    "size",
    "parentIndex",
    "strokeWeight",
    "strokeAlign",
    "strokeJoin",
];

/// A listed value's payload past this many bytes is shared, so one large type does not widen all.
const LISTED_INLINE_BYTES: usize = 24;

/// The record's own methods, which no field's accessor may share a name with.
const METHODS: &[&str] = &[
    "has",
    "clear",
    "take",
    "copy_from",
    "same",
    "is_empty",
    "retain",
    "overlay",
    "find",
    "put",
    "remove",
    "sparse",
    "values",
    "values_mut",
    "unlist",
];

fn primitive_bytes(name: &str) -> Option<usize> {
    Some(match name {
        "bool" | "byte" => 1,
        "int" | "uint" => 4,
        "float" | "int64" | "uint64" => 8,
        "string" => 24,
        _ => return None,
    })
}

/// A `NodeChange` field as the generated record keeps it.
struct Entry<'d> {
    field: &'d Field,
    member: Ident,
    plain: String,
    variant: Ident,
    /// The field's type as the record would hold it, a message boxed.
    ty: String,
    inline: bool,
    /// A listed value kept behind an `Arc`: one that owns memory, or is too large to list inline.
    /// Copying a record then shares these with the original, and a value read once for a
    /// component is freed once however many instances take it.
    shared: bool,
}

/// About how many bytes a field's value takes in place, to decide what a listed value boxes.
fn bytes_of(field: &Field, by_name: &HashMap<&str, &Definition>) -> usize {
    if field.is_array {
        return 24;
    }
    let name = field.ty.as_deref().unwrap_or_default();
    if let Some(bytes) = primitive_bytes(name) {
        return bytes;
    }
    match by_name.get(name) {
        None => 8,
        Some(definition) => match definition.kind {
            Kind::Message => 8,
            Kind::Enum => 16,
            Kind::Struct => definition
                .fields
                .iter()
                .map(|inner| bytes_of(inner, by_name))
                .sum(),
        },
    }
}

fn entries<'d>(
    root: &'d Definition,
    definitions: &[&'d Definition],
    types: &Types,
) -> Result<Vec<Entry<'d>>, String> {
    let by_name: HashMap<&str, &Definition> = definitions
        .iter()
        .map(|definition| (definition.name.as_str(), *definition))
        .collect();
    for name in INLINE {
        if !root.fields.iter().any(|field| field.name == *name) {
            return Err(format!("{ROOT} has no field {name} to keep inline"));
        }
    }
    let all: Vec<Entry> = root
        .fields
        .iter()
        .map(|field| {
            let inline = INLINE.contains(&field.name.as_str());
            Entry {
                field,
                member: member(&field.name),
                plain: plain(&field.name),
                variant: ident(&pascal(&snake(&field.name))),
                ty: types.of(field),
                inline,
                shared: !inline
                    && (field.is_array
                        || field.ty.as_deref() == Some("string")
                        || types.of(field).starts_with("Box<")
                        || bytes_of(field, &by_name) > LISTED_INLINE_BYTES),
            }
        })
        .collect();
    let mut methods: HashMap<String, &str> = HashMap::new();
    for entry in &all {
        let names = [
            entry.plain.clone(),
            format!("{}_mut", entry.plain),
            format!("set_{}", entry.plain),
            format!("take_{}", entry.plain),
        ];
        for method in names {
            if let Some(owner) = methods.insert(method.clone(), &entry.field.name) {
                return Err(format!(
                    "{ROOT} accessor {method} names both {owner} and {}",
                    entry.field.name
                ));
            }
        }
    }
    let taken: HashSet<&str> = methods.keys().map(String::as_str).collect();
    if let Some(method) = METHODS.iter().find(|method| taken.contains(**method)) {
        return Err(format!("{ROOT} accessor {method} is a method name"));
    }
    Ok(all)
}

/// A field's `x`, `x_mut`, `set_x`, and `take_x`. A caller sees a message without its box or
/// `Arc` and a number or flag by value; `x_mut` copies a shared value another record holds.
fn accessors(entry: &Entry) -> TokenStream {
    let Entry {
        member,
        plain,
        variant,
        ty,
        inline,
        shared,
        field,
        ..
    } = entry;
    let message = ty.starts_with("Box<");
    let value = parse_type(if message { &ty[4..ty.len() - 1] } else { ty });
    let stored = message || *shared;
    let kiwi = field.ty.as_deref().unwrap_or_default();
    let copied = !field.is_array && primitive_bytes(kiwi).is_some() && kiwi != "string";
    let shown = stored.then(|| quote! { .map(|value| &**value) });
    let shown_mut = if *shared {
        Some(quote! { .map(Arc::make_mut) })
    } else {
        stored.then(|| quote! { .map(|value| &mut **value) })
    };
    let read = if copied {
        quote! { Option<#value> }
    } else {
        quote! { Option<&#value> }
    };
    let copy = copied.then(|| quote! { .copied() });
    let wrap = if *shared {
        quote! { Arc::new(value) }
    } else if stored {
        quote! { Box::new(value) }
    } else {
        quote! { value }
    };
    let unwrap = if *shared {
        quote! { Arc::unwrap_or_clone(value) }
    } else if stored {
        quote! { *value }
    } else {
        quote! { value }
    };
    let docs = doc(&format!("`{}`.", field.name));
    let get_mut = ident(&format!("{plain}_mut"));
    let set = ident(&format!("set_{plain}"));
    let take = ident(&format!("take_{plain}"));
    if *inline {
        return quote! {
            #docs
            pub fn #member(&self) -> #read { self.#member.as_ref() #shown #copy }
            pub fn #get_mut(&mut self) -> Option<&mut #value> { self.#member.as_mut() #shown_mut }
            pub fn #set(&mut self, value: Option<#value>) { self.#member = value.map(|value| #wrap); }
            pub fn #take(&mut self) -> Option<#value> { self.#member.take().map(|value| #unwrap) }
        };
    }
    quote! {
        #docs
        pub fn #member(&self) -> #read {
            match self.sparse(NodeField::#variant) { Some(NodeValue::#variant(value)) => Some(value), _ => None } #shown #copy
        }
        pub fn #get_mut(&mut self) -> Option<&mut #value> {
            match self.find(NodeField::#variant) {
                Ok(at) => match &mut self.sparse[at] { NodeValue::#variant(value) => Some(value), _ => None },
                Err(_) => None,
            } #shown_mut
        }
        pub fn #set(&mut self, value: Option<#value>) {
            self.put(NodeField::#variant, value.map(|value| NodeValue::#variant(#wrap)));
        }
        pub fn #take(&mut self) -> Option<#value> {
            match self.remove(NodeField::#variant) { Some(NodeValue::#variant(value)) => Some(#unwrap), _ => None }
        }
    }
}

/// `NodeValue`, `NodeChange`, its accessors and field operations, and its serde.
#[expect(
    clippy::too_many_lines,
    reason = "one template of the generated source, which reads as that source does"
)]
pub fn node_change(
    root: &Definition,
    definitions: &[&Definition],
    types: &Types,
) -> Result<TokenStream, String> {
    let all = entries(root, definitions, types)?;
    let (inline, listed): (Vec<&Entry>, Vec<&Entry>) = all.iter().partition(|entry| entry.inline);
    let root_name = ident(ROOT);

    let listed_variants: Vec<_> = listed.iter().map(|entry| &entry.variant).collect();
    let listed_payloads = listed.iter().map(|entry| {
        let ty = parse_type(unboxed(&entry.ty));
        if entry.shared {
            quote! { Arc<#ty> }
        } else {
            ty
        }
    });
    // A shared value serializes as the value it shares.
    let listed_shown = listed.iter().map(|entry| {
        if entry.shared {
            quote! { &**value }
        } else {
            quote! { value }
        }
    });
    let listed_names: Vec<&str> = listed
        .iter()
        .map(|entry| entry.field.name.as_str())
        .collect();
    let inline_members: Vec<_> = inline.iter().map(|entry| &entry.member).collect();
    let inline_variants: Vec<_> = inline.iter().map(|entry| &entry.variant).collect();
    let inline_names: Vec<&str> = inline
        .iter()
        .map(|entry| entry.field.name.as_str())
        .collect();
    let inline_types = inline.iter().map(|entry| parse_type(&entry.ty));
    let all_variants: Vec<_> = all.iter().map(|entry| &entry.variant).collect();
    let field_count = proc_macro2::Literal::usize_unsuffixed(all.len());
    let accessors = all.iter().map(accessors);
    // An explicit null reads as the field left out, as a derived `Option` field reads it.
    let reads = all.iter().map(|entry| {
        let kiwi = entry.field.name.as_str();
        let member = &entry.member;
        let variant = &entry.variant;
        if entry.inline {
            return quote! { #kiwi => node.#member = map.next_value()?, };
        }
        let ty = parse_type(unboxed(&entry.ty));
        let value = if entry.shared {
            quote! { Arc::new(value) }
        } else {
            quote! { value }
        };
        quote! {
            #kiwi => match map.next_value::<Option<#ty>>()? {
                Some(value) => node.sparse.push(NodeValue::#variant(#value)),
                None => node.unlist(NodeField::#variant),
            },
        }
    });
    let expecting = format!("a {ROOT}");

    let value_doc = doc(&format!(
        "A value of a `{ROOT}` field kept outside its inline fields."
    ));
    Ok(quote! {
        #value_doc
        #[derive(Debug, Clone, PartialEq)]
        pub enum NodeValue { #( #listed_variants(#listed_payloads), )* }

        impl NodeValue {
            /// The field the value is for.
            pub fn field(&self) -> NodeField {
                match self { #( Self::#listed_variants(_) => NodeField::#listed_variants, )* }
            }
        }

        #[derive(Debug, Clone, Default, PartialEq)]
        pub struct #root_name {
            #( #inline_members: Option<#inline_types>, )*
            /// The other fields the record sets, sorted by field.
            sparse: Vec<NodeValue>,
        }

        impl #root_name {
            fn find(&self, field: NodeField) -> Result<usize, usize> {
                self.sparse.binary_search_by(|value| value.field().cmp(&field))
            }

            fn put(&mut self, field: NodeField, value: Option<NodeValue>) {
                match (self.find(field), value) {
                    (Ok(at), Some(value)) => self.sparse[at] = value,
                    (Ok(at), None) => {
                        self.sparse.remove(at);
                    }
                    (Err(at), Some(value)) => self.sparse.insert(at, value),
                    (Err(_), None) => {}
                }
            }

            fn remove(&mut self, field: NodeField) -> Option<NodeValue> {
                self.find(field).ok().map(|at| self.sparse.remove(at))
            }

            /// Drops every listed value for a field, sorted or not, as a later null does.
            fn unlist(&mut self, field: NodeField) {
                self.sparse.retain(|value| value.field() != field);
            }

            fn sparse(&self, field: NodeField) -> Option<&NodeValue> {
                self.find(field).ok().map(|at| &self.sparse[at])
            }

            /// The fields the record sets: its inline fields, then the listed ones by field.
            pub fn fields(&self) -> impl Iterator<Item = NodeField> + '_ {
                [ #( self.#inline_members.is_some().then_some(NodeField::#inline_variants), )* ]
                    .into_iter()
                    .flatten()
                    .chain(self.sparse.iter().map(NodeValue::field))
            }

            /// The values the record sets outside its inline fields, by field.
            pub fn values(&self) -> core::slice::Iter<'_, NodeValue> {
                self.sparse.iter()
            }

            /// `values`, to change in place; crate-only, since replacing a value with another field's
            /// would leave the list with two values for one field.
            pub(crate) fn values_mut(&mut self) -> core::slice::IterMut<'_, NodeValue> {
                self.sparse.iter_mut()
            }

            #(#accessors)*

            /// Sets every field `other` sets to `other`'s value.
            pub fn overlay(&mut self, other: Self) {
                #( if other.#inline_members.is_some() { self.#inline_members = other.#inline_members; } )*
                for value in other.sparse {
                    self.put(value.field(), Some(value));
                }
            }

            /// Every field, in schema order.
            pub const FIELDS: [NodeField; #field_count] = [ #( NodeField::#all_variants, )* ];

            /// Whether the record sets a field.
            pub fn has(&self, field: NodeField) -> bool {
                match field {
                    #( NodeField::#inline_variants => self.#inline_members.is_some(), )*
                    _ => self.find(field).is_ok(),
                }
            }

            /// Leaves a field out.
            pub fn clear(&mut self, field: NodeField) {
                match field {
                    #( NodeField::#inline_variants => self.#inline_members = None, )*
                    _ => {
                        self.remove(field);
                    }
                }
            }

            /// Moves a field from `other` into this record, where `other` sets it.
            pub fn take(&mut self, other: &mut Self, field: NodeField) {
                match field {
                    #( NodeField::#inline_variants => if other.#inline_members.is_some() { self.#inline_members = other.#inline_members.take() }, )*
                    _ => {
                        if let Some(value) = other.remove(field) {
                            self.put(field, Some(value));
                        }
                    }
                }
            }

            /// Sets a field to `other`'s value, or leaves it out where `other` does.
            pub fn copy_from(&mut self, other: &Self, field: NodeField) {
                match field {
                    #( NodeField::#inline_variants => self.#inline_members = other.#inline_members.clone(), )*
                    _ => self.put(field, other.sparse(field).cloned()),
                }
            }

            /// Whether both records have the same value for a field, or both leave it out.
            pub fn same(&self, other: &Self, field: NodeField) -> bool {
                match field {
                    #( NodeField::#inline_variants => self.#inline_members == other.#inline_members, )*
                    _ => self.sparse(field) == other.sparse(field),
                }
            }

            /// Whether the record sets no field.
            pub fn is_empty(&self) -> bool {
                #( self.#inline_members.is_none() && )* self.sparse.is_empty()
            }

            /// Leaves out every field `keep` rejects.
            pub fn retain(&mut self, keep: impl Fn(NodeField) -> bool) {
                #( if !keep(NodeField::#inline_variants) { self.#inline_members = None; } )*
                self.sparse.retain(|value| keep(value.field()));
            }
        }

        impl Serialize for #root_name {
            fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                use serde::ser::SerializeMap;
                let mut map = serializer.serialize_map(None)?;
                #( if let Some(value) = &self.#inline_members { map.serialize_entry(#inline_names, value)?; } )*
                for value in &self.sparse {
                    match value {
                        #( NodeValue::#listed_variants(value) => map.serialize_entry(#listed_names, #listed_shown)?, )*
                    }
                }
                map.end()
            }
        }

        /// A file writes fields in its own order; the record sorts the listed ones, and a later
        /// value for a field wins.
        impl<'a> Deserialize<'a> for #root_name {
            fn deserialize<D: Deserializer<'a>>(deserializer: D) -> Result<Self, D::Error> {
                struct Visit;
                impl<'a> serde::de::Visitor<'a> for Visit {
                    type Value = #root_name;
                    fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
                        formatter.write_str(#expecting)
                    }
                    fn visit_map<M: serde::de::MapAccess<'a>>(self, mut map: M) -> Result<Self::Value, M::Error> {
                        let mut node = #root_name::default();
                        while let Some(key) = map.next_key::<Name<'a>>()? {
                            match key.0.as_ref() {
                                #(#reads)*
                                _ => {
                                    map.next_value::<serde::de::IgnoredAny>()?;
                                }
                            }
                        }
                        if !node.sparse.is_sorted_by_key(NodeValue::field) {
                            node.sparse.sort_by_key(NodeValue::field);
                        }
                        if node.sparse.windows(2).any(|pair| pair[0].field() == pair[1].field()) {
                            let mut deduplicated: Vec<NodeValue> = Vec::with_capacity(node.sparse.len());
                            for value in node.sparse.drain(..) {
                                match deduplicated.last_mut() {
                                    Some(last) if last.field() == value.field() => *last = value,
                                    _ => deduplicated.push(value),
                                }
                            }
                            node.sparse = deduplicated;
                        }
                        Ok(node)
                    }
                }
                deserializer.deserialize_struct(#ROOT, &[], Visit)
            }
        }
    })
}

/// A message's type without the box a record would keep it in.
fn unboxed(ty: &str) -> &str {
    ty.strip_prefix("Box<")
        .and_then(|inner| inner.strip_suffix('>'))
        .unwrap_or(ty)
}
