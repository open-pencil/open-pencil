//! The records from which a read could reach a component loop, following
//! `packages/fig/src/instance-overrides/loops/references.ts`. A loop runs through named records
//! only, since a read enters a record's subtree by choosing it, so only records that name others
//! and the records they name are graphed: a named record leads to every record named inside it,
//! and to every named record it holds. A document without a loop, as Figma and `OpenPencil` write
//! them, has none.

use crate::index::{GuidMap, GuidSet, Index, NO_GUID, Run};

/// What a repair needs to know of a document's references.
pub struct References {
    /// Records from which a read could reach a component loop.
    pub reaching: GuidSet,
    /// Each slot content frame to the record whose assignment shows it.
    pub slot_assigners: GuidMap<u64, u64>,
}

/// A record's parent, where the record is in the document.
pub fn parent_of(index: &Index, guid: u64) -> Option<u64> {
    let record = index.find(guid)?;
    let parent = index.records[record as usize].parent;
    (parent != NO_GUID).then_some(parent)
}

/// The components and slot content a run of assignments names.
fn push_assigned(index: &Index, run: Run, named: &mut Vec<u64>, slots: &mut Vec<u64>) {
    for value in index.assignments[run.range()]
        .iter()
        .filter_map(|assignment| assignment.value)
    {
        if value.component != NO_GUID {
            named.push(value.component);
        }
        if value.slot != NO_GUID {
            named.push(value.slot);
            slots.push(value.slot);
        }
    }
}

/// The components that a record and its ancestors' definitions default to, found once per record:
/// a set's variants share their ancestors.
struct Above<'a> {
    index: &'a Index,
    defaults: &'a GuidMap<u64, Vec<u64>>,
    found: GuidMap<u64, Vec<u64>>,
}

impl Above<'_> {
    fn of(&mut self, start: Option<u64>) -> Vec<u64> {
        let mut chain = Vec::new();
        let mut at = start;
        while let Some(id) = at {
            if self.found.contains_key(&id) {
                break;
            }
            chain.push(id);
            at = parent_of(self.index, id);
        }
        let mut outer = at
            .and_then(|id| self.found.get(&id).cloned())
            .unwrap_or_default();
        for id in chain.into_iter().rev() {
            let mut own = self.defaults.get(&id).cloned().unwrap_or_default();
            own.extend_from_slice(&outer);
            self.found.insert(id, own.clone());
            outer = own;
        }
        outer
    }
}

impl References {
    pub fn of(index: &Index) -> Self {
        let mut naming: Vec<(u64, Vec<u64>)> = Vec::new();
        let mut defaults: GuidMap<u64, Vec<u64>> = GuidMap::default();
        // Records with a definition that takes its default from an ancestor's, as a variant's do.
        let mut linking: Vec<u64> = Vec::new();
        let mut slot_assigners: GuidMap<u64, u64> = GuidMap::default();
        let mut slots = Vec::new();
        for record in &index.records {
            // Every record a read could expand in its place: the component it shows, the ones its
            // overrides swap in, and the values it assigns to swap and slot properties.
            let mut targets = Vec::new();
            if record.component != NO_GUID {
                targets.push(record.component);
            }
            for entry in &index.overrides[record.overrides.range()] {
                if entry.swap != NO_GUID {
                    targets.push(entry.swap);
                }
                push_assigned(index, entry.assignments, &mut targets, &mut slots);
            }
            push_assigned(index, record.assignments, &mut targets, &mut slots);
            for content in slots.drain(..) {
                slot_assigners.insert(content, record.guid);
            }
            let definitions = &index.definitions[record.definitions.range()];
            let own: Vec<u64> = definitions
                .iter()
                .filter_map(|definition| definition.initial)
                .map(|value| value.component)
                .filter(|&component| component != NO_GUID)
                .collect();
            if definitions
                .iter()
                .any(|definition| definition.parent != NO_GUID)
            {
                linking.push(record.guid);
            }
            targets.extend_from_slice(&own);
            if !own.is_empty() {
                defaults.insert(record.guid, own);
            }
            if !targets.is_empty() {
                naming.push((record.guid, targets));
            }
        }
        // A linked definition is completed from an ancestor's, so the record can name any default
        // its ancestors' definitions give.
        let mut above = Above {
            index,
            defaults: &defaults,
            found: GuidMap::default(),
        };
        for id in linking {
            let inherited = above.of(parent_of(index, id));
            if !inherited.is_empty() {
                naming.push((id, inherited));
            }
        }
        let edges = named_edges(index, &naming);
        let looped = records_in_loops(&edges);
        if looped.is_empty() {
            return Self {
                reaching: looped,
                slot_assigners,
            };
        }
        let mut reaching = reaching_back(&edges, looped);
        // Records nothing names reach a loop through what they hold, as a page or a component
        // placed before the loop does; a repair walks the components among them in layer order.
        for (id, targets) in &naming {
            if targets.iter().any(|target| reaching.contains(target)) {
                // The record and its ancestors; `Index::build` refuses a parent loop.
                let mut current = Some(*id);
                while let Some(holder) = current {
                    reaching.insert(holder);
                    current = parent_of(index, holder);
                }
            }
        }
        Self {
            reaching,
            slot_assigners,
        }
    }
}

/// Each named record to the records it leads to.
fn named_edges(index: &Index, naming: &[(u64, Vec<u64>)]) -> GuidMap<u64, Vec<u64>> {
    let mut named: Vec<u64> = Vec::new();
    let mut is_named = GuidSet::default();
    for target in naming.iter().flat_map(|(_, targets)| targets) {
        if is_named.insert(*target) {
            named.push(*target);
        }
    }
    // The nearest named record holding each record, the record included, found once per record:
    // one further out reaches the records inside through it.
    let mut holders: GuidMap<u64, Option<u64>> = GuidMap::default();
    let mut holder_of = |id: u64| -> Option<u64> {
        let mut climbed = Vec::new();
        let mut holder = None;
        let mut current = Some(id);
        while let Some(at) = current {
            if let Some(&known) = holders.get(&at) {
                holder = known;
                break;
            }
            if climbed.contains(&at) {
                break;
            }
            climbed.push(at);
            if is_named.contains(&at) {
                holder = Some(at);
                break;
            }
            current = parent_of(index, at);
        }
        for at in climbed {
            holders.insert(at, holder);
        }
        holder
    };
    let mut edges: GuidMap<u64, Vec<u64>> = GuidMap::default();
    for (id, targets) in naming {
        if let Some(holder) = holder_of(*id) {
            edges.entry(holder).or_default().extend_from_slice(targets);
        }
    }
    // A named record inside another is expanded with it, so the outer one leads to it too: a
    // self-instance that some placement also uses as its base still closes its loop, and so does
    // a component defined inside the component it holds an instance of.
    for &id in &named {
        if let Some(holder) = parent_of(index, id).and_then(&mut holder_of) {
            edges.entry(holder).or_default().push(id);
        }
    }
    edges
}

/// Tarjan's strongly connected components, without recursion.
#[derive(Default)]
struct Tarjan {
    /// Each record's visit number, and the lowest one it reaches back to.
    order: GuidMap<u64, (usize, usize)>,
    stack: Vec<u64>,
    on_stack: GuidSet,
}

impl Tarjan {
    fn visit(&mut self, id: u64) {
        let at = self.order.len();
        self.order.insert(id, (at, at));
        self.stack.push(id);
        self.on_stack.insert(id);
    }

    fn lower(&mut self, id: u64, to: usize) {
        if let Some((_, lowest)) = self.order.get_mut(&id) {
            *lowest = (*lowest).min(to);
        }
    }

    fn entry(&self, id: u64) -> (usize, usize) {
        self.order.get(&id).copied().unwrap_or_default()
    }
}

/// Records in a loop of `edges`.
fn records_in_loops(edges: &GuidMap<u64, Vec<u64>>) -> GuidSet {
    let mut tarjan = Tarjan::default();
    let mut looped = GuidSet::default();
    for &start in edges.keys() {
        if tarjan.order.contains_key(&start) {
            continue;
        }
        tarjan.visit(start);
        let mut frames: Vec<(u64, usize)> = vec![(start, 0)];
        while let Some(&(id, next)) = frames.last() {
            let targets = edges.get(&id).map_or(&[][..], Vec::as_slice);
            if let Some(&target) = targets.get(next) {
                if let Some(frame) = frames.last_mut() {
                    frame.1 += 1;
                }
                if !tarjan.order.contains_key(&target) {
                    tarjan.visit(target);
                    frames.push((target, 0));
                } else if tarjan.on_stack.contains(&target) {
                    tarjan.lower(id, tarjan.entry(target).0);
                }
                continue;
            }
            frames.pop();
            let (visited, lowest) = tarjan.entry(id);
            if let Some(&(parent, _)) = frames.last() {
                tarjan.lower(parent, lowest);
            }
            if lowest != visited {
                continue;
            }
            let mut members = Vec::new();
            while let Some(member) = tarjan.stack.pop() {
                tarjan.on_stack.remove(&member);
                members.push(member);
                if member == id {
                    break;
                }
            }
            if members.len() > 1 || targets.contains(&id) {
                looped.extend(members);
            }
        }
    }
    looped
}

/// `looped` and every record with an edge that leads to one of them.
fn reaching_back(edges: &GuidMap<u64, Vec<u64>>, looped: GuidSet) -> GuidSet {
    let mut referrers: GuidMap<u64, Vec<u64>> = GuidMap::default();
    for (&id, targets) in edges {
        for &target in targets {
            referrers.entry(target).or_default().push(id);
        }
    }
    let mut queue: Vec<u64> = looped.iter().copied().collect();
    let mut reaching = looped;
    while let Some(next) = queue.pop() {
        for &referrer in referrers.get(&next).map_or(&[][..], Vec::as_slice) {
            if reaching.insert(referrer) {
                queue.push(referrer);
            }
        }
    }
    reaching
}
