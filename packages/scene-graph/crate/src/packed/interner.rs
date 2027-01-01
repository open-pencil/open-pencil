//! Keeps each distinct run of items once, in the order first seen.

use std::hash::{BuildHasher, Hash};

use hashbrown::HashTable;
use rustc_hash::FxBuildHasher;

pub(super) struct Interner<T> {
    items: Vec<T>,
    /// Where each run ends.
    ends: Vec<usize>,
    at: HashTable<usize>,
}

/// How far an interner had got.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Mark {
    items: usize,
    runs: usize,
}

impl<T> Default for Interner<T> {
    fn default() -> Self {
        Self {
            items: Vec::new(),
            ends: Vec::new(),
            at: HashTable::new(),
        }
    }
}

fn run<'i, T>(items: &'i [T], ends: &[usize], at: usize) -> &'i [T] {
    let start = at.checked_sub(1).map_or(0, |before| ends[before]);
    &items[start..ends[at]]
}

impl<T: Copy + Eq + Hash> Interner<T> {
    /// The position of a run among the distinct ones.
    pub(super) fn intern(&mut self, wanted: &[T]) -> usize {
        let Self { items, ends, at } = self;
        let hash = |run: &[T]| FxBuildHasher.hash_one(run);
        let entry = at.entry(
            hash(wanted),
            |&known| run(items, ends, known) == wanted,
            |&known| hash(run(items, ends, known)),
        );
        match entry {
            hashbrown::hash_table::Entry::Occupied(known) => *known.get(),
            hashbrown::hash_table::Entry::Vacant(free) => {
                let next = ends.len();
                free.insert(next);
                items.extend_from_slice(wanted);
                ends.push(items.len());
                next
            }
        }
    }

    pub(super) fn get(&self, at: usize) -> &[T] {
        run(&self.items, &self.ends, at)
    }

    pub(super) fn mark(&self) -> Mark {
        Mark {
            items: self.items.len(),
            runs: self.ends.len(),
        }
    }

    /// The lengths of the runs added since `mark`, and their items one after another.
    pub(super) fn since(&self, mark: &Mark) -> (impl Iterator<Item = usize>, &[T]) {
        let ends = self.ends[mark.runs..].iter();
        let lengths = ends.scan(mark.items, |start, &end| {
            let length = end - *start;
            *start = end;
            Some(length)
        });
        (lengths, &self.items[mark.items..])
    }
}
