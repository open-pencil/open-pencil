//! System font discovery through fontique, which reads each face's attributes from the font
//! files the platform reports.

use fontique::{Blob, Collection, CollectionOptions, FontInfo, FontStyle, SourceCache};
use std::sync::{Arc, Mutex, OnceLock};

use super::names::{face_names, spelling, FaceNames};
use super::style::style_name;

struct Catalog {
    collection: Collection,
    cache: SourceCache,
    /// What the fonts the collection lists name themselves, read once per collection.
    scan: Option<Arc<Scan>>,
    /// Counts the collections made, so a scan of one that was replaced is not kept.
    generation: u64,
}

/// The installed families and the faces listed under another family, from one read of each
/// face's names.
pub struct Scan {
    pub families: Vec<(String, Vec<ListedFace>)>,
    pub elsewhere: Vec<ListedElsewhere>,
    /// The collection the scan read, whose positions `elsewhere` holds.
    generation: u64,
}

/// A face Windows lists under a family other than the one its font names, as it lists a variable
/// font's optical sizes or a face beyond regular, bold, and italic as families of their own.
#[derive(Clone, Debug, PartialEq)]
pub struct ListedElsewhere {
    pub family: String,
    pub listed: String,
    pub position: usize,
}

static CATALOG: OnceLock<Mutex<Catalog>> = OnceLock::new();

fn system_collection() -> Collection {
    Collection::new(CollectionOptions {
        shared: false,
        system_fonts: true,
    })
}

fn with_catalog<T>(f: impl FnOnce(&mut Catalog) -> T) -> T {
    let catalog = CATALOG.get_or_init(|| {
        Mutex::new(Catalog {
            collection: system_collection(),
            cache: SourceCache::default(),
            scan: None,
            generation: 0,
        })
    });
    let mut catalog = catalog
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    f(&mut catalog)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FaceTraits {
    pub weight: f32,
    pub italic: bool,
}

impl FaceTraits {
    fn of(font: &FontInfo) -> Self {
        Self {
            weight: font.weight().value(),
            italic: !matches!(font.style(), FontStyle::Normal),
        }
    }
}

/// A face the catalog hands the frontend to choose among and load: where the collection it was
/// listed from lists it. A handle from a collection replaced since loads nothing.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceHandle {
    generation: u64,
    listed: String,
    position: usize,
}

pub struct Face {
    pub data: Blob<u8>,
    pub index: u32,
}

/// A face as the frontend lists it: the name its font gives it, its weight, and its slant.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct ListedFace {
    pub style: String,
    pub weight: f32,
    pub italic: bool,
}

/// The faces a font file draws, by the names it gives them: each named instance of a variable
/// font, at its weight, else the face's own style name. A face whose font names it nothing takes
/// the standard name of its weight.
pub fn listed_faces(traits: &FaceTraits, names: &FaceNames) -> Vec<ListedFace> {
    let mut faces: Vec<ListedFace> = names
        .instances
        .iter()
        .map(|instance| ListedFace {
            style: instance.name.clone(),
            weight: instance.weight.unwrap_or(traits.weight),
            italic: traits.italic,
        })
        .collect();
    // The face the file draws by default, unless one of its instances already names it.
    let own = names
        .style
        .clone()
        .unwrap_or_else(|| style_name(traits.weight, traits.italic));
    if !faces
        .iter()
        .any(|face| spelling(&face.style) == spelling(&own))
    {
        faces.push(ListedFace {
            style: own,
            weight: traits.weight,
            italic: traits.italic,
        });
    }
    faces
}

/// The names a face's font gives it, read from the font file without caching its data.
fn names_of(font: &FontInfo) -> FaceNames {
    font.load(None)
        .map(|data| face_names(data.as_ref(), font.index()))
        .unwrap_or_default()
}

/// Visible families with each face they list, by the names their fonts give them.
pub fn families() -> Vec<(String, Vec<ListedFace>)> {
    scan().families.clone()
}

/// Lists the system fonts again, as installed now: the next listing or load reads them anew.
pub fn rescan() {
    with_catalog(|catalog| {
        catalog.collection = system_collection();
        catalog.cache = SourceCache::default();
        catalog.scan = None;
        catalog.generation += 1;
    });
}

/// The scan of the current collection. Each face's names are read after the catalog lock is
/// let go, so faces keep loading meanwhile.
fn scan() -> Arc<Scan> {
    let listed = with_catalog(|catalog| match &catalog.scan {
        Some(scan) => Err(scan.clone()),
        None => Ok((catalog.generation, listed_families(&mut catalog.collection))),
    });
    let (generation, listed) = match listed {
        Ok(listed) => listed,
        Err(scan) => return scan,
    };
    let faces = listed
        .into_iter()
        .map(|(name, fonts)| {
            let faces = fonts
                .iter()
                .map(|font| (FaceTraits::of(font), names_of(font)))
                .collect();
            (name, faces)
        })
        .collect();
    let scan = Arc::new(Scan {
        generation,
        ..scan_of(faces)
    });
    with_catalog(|catalog| {
        if catalog.generation != generation {
            return scan;
        }
        catalog.scan.get_or_insert(scan).clone()
    })
}

/// The families by the names their fonts give them, and the faces listed under another family,
/// in listed family name order, so a family's faces come in the same order on every launch.
pub fn scan_of(mut listed: Vec<(String, Vec<(FaceTraits, FaceNames)>)>) -> Scan {
    listed.sort_by(|a, b| a.0.cmp(&b.0));
    let elsewhere = index_listed_elsewhere(listed.clone(), |(_, names)| {
        names
            .family
            .iter()
            .chain(names.legacy_family.iter())
            .cloned()
            .collect()
    });
    Scan {
        families: families_by_own_name(listed),
        elsewhere,
        generation: 0,
    }
}

/// Faces grouped by the family their font names, as Figma lists them, else by the family the
/// platform lists them under, in the order first listed. Windows lists a family by weight,
/// width, and slant alone, so it lists each optical size of Segoe UI Variable as a family of its
/// own ("Segoe UI Variable Display"), each holding the file's every named instance; the font
/// names one family, "Segoe UI Variable", whose faces are those instances once each.
pub fn families_by_own_name(
    listed: Vec<(String, Vec<(FaceTraits, FaceNames)>)>,
) -> Vec<(String, Vec<ListedFace>)> {
    let mut families: Vec<(String, Vec<ListedFace>)> = Vec::new();
    for (listed_name, fonts) in listed {
        for (traits, names) in fonts {
            let family = names.family.clone().unwrap_or_else(|| listed_name.clone());
            let index = match families
                .iter()
                .position(|(name, _)| spelling(name) == spelling(&family))
            {
                Some(index) => index,
                None => {
                    families.push((family, Vec::new()));
                    families.len() - 1
                }
            };
            let faces = &mut families[index].1;
            for face in listed_faces(&traits, &names) {
                // An upright and an italic file may each name an instance "Bold".
                if !faces.iter().any(|listed| {
                    spelling(&listed.style) == spelling(&face.style) && listed.italic == face.italic
                }) {
                    faces.push(face);
                }
            }
        }
    }
    families
}

/// The faces the platform lists under `family`, and with `elsewhere` also those listed under
/// another family whose font names `family`, its own or its legacy one, for the frontend to
/// choose among as every host does (`chooseInstalledFace` in Core). Only `elsewhere` waits for
/// the scan of every face's names.
pub fn family_faces(family: &str, elsewhere: bool) -> Vec<(FaceHandle, Face)> {
    if !elsewhere {
        return with_catalog(|catalog| {
            let listed = catalog
                .collection
                .family_by_name(family)
                .map(|info| (info.name().to_string(), info.fonts().to_vec()));
            let Some((listed, fonts)) = listed else {
                return Vec::new();
            };
            let generation = catalog.generation;
            fonts
                .iter()
                .enumerate()
                .filter_map(|(position, font)| {
                    let handle = FaceHandle {
                        generation,
                        listed: listed.clone(),
                        position,
                    };
                    Some((handle, unloaded_face(font)?))
                })
                .collect()
        });
    }
    loop {
        let scan = scan();
        // A rescan meanwhile lists other fonts at the positions the scan read: scan it again.
        let found = with_catalog(|catalog| {
            (catalog.generation == scan.generation).then(|| {
                listed_elsewhere_of(&scan.elsewhere, family)
                    .filter_map(|face| {
                        let font = catalog
                            .collection
                            .family_by_name(&face.listed)?
                            .fonts()
                            .get(face.position)?
                            .clone();
                        let handle = FaceHandle {
                            generation: scan.generation,
                            listed: face.listed.clone(),
                            position: face.position,
                        };
                        Some((handle, unloaded_face(&font)?))
                    })
                    .collect()
            })
        });
        if let Some(found) = found {
            break found;
        }
    }
}

/// The face's data, mapped from its file rather than read into the catalog's cache.
fn unloaded_face(font: &FontInfo) -> Option<Face> {
    Some(Face {
        data: font.load(None)?,
        index: font.index(),
    })
}

/// The face a handle names, or none when its collection was replaced since.
pub fn load_handle(handle: &FaceHandle) -> Option<Face> {
    with_catalog(|catalog| {
        if catalog.generation != handle.generation {
            return None;
        }
        let font = catalog
            .collection
            .family_by_name(&handle.listed)?
            .fonts()
            .get(handle.position)?
            .clone();
        Some(Face {
            data: font.load(Some(&mut catalog.cache))?,
            index: font.index(),
        })
    })
}

pub fn listed_elsewhere_of<'a>(
    index: &'a [ListedElsewhere],
    family: &str,
) -> impl Iterator<Item = &'a ListedElsewhere> {
    let wanted = spelling(family);
    index
        .iter()
        .filter(move |face| spelling(&face.family) == wanted)
}

fn listed_families(collection: &mut Collection) -> Vec<(String, Vec<FontInfo>)> {
    let names: Vec<String> = collection
        .family_names()
        .filter(|name| !name.starts_with('.'))
        .map(String::from)
        .collect();
    names
        .into_iter()
        .filter_map(|listed| {
            let fonts = collection.family_by_name(&listed)?.fonts().to_vec();
            Some((listed, fonts))
        })
        .collect()
}

/// The faces whose font names a family other than the one they are listed under, by each family
/// it names, in family name order, so the faces found for a family come in the same order on
/// every launch.
pub fn index_listed_elsewhere<Font>(
    mut families: Vec<(String, Vec<Font>)>,
    named_families: impl Fn(&Font) -> Vec<String>,
) -> Vec<ListedElsewhere> {
    families.sort_by(|a, b| a.0.cmp(&b.0));
    let mut index = Vec::new();
    for (listed, fonts) in families {
        for (position, font) in fonts.iter().enumerate() {
            let mut named = named_families(font);
            named.dedup_by(|a, b| spelling(a) == spelling(b));
            for family in named {
                if spelling(&family) != spelling(&listed) {
                    index.push(ListedElsewhere {
                        family,
                        listed: listed.clone(),
                        position,
                    });
                }
            }
        }
    }
    index
}

#[cfg(test)]
mod tests {
    use super::super::names::NamedInstance;
    use super::*;

    fn face(weight: f32, italic: bool) -> FaceTraits {
        FaceTraits { weight, italic }
    }

    fn listed(family: &str, listed: &str, position: usize) -> ListedElsewhere {
        ListedElsewhere {
            family: family.to_string(),
            listed: listed.to_string(),
            position,
        }
    }

    #[test]
    fn finds_the_faces_listed_under_another_family_by_the_family_their_font_names() {
        let index = [
            listed("Acme Sans", "Acme Sans Compressed", 0),
            listed("Acme Sans", "Acme Sans Compressed", 1),
            listed("Acme Serif", "Acme Serif Display", 0),
        ];
        let found: Vec<_> = listed_elsewhere_of(&index, "acme sans").collect();
        assert_eq!(found, vec![&index[0], &index[1]]);
        assert_eq!(listed_elsewhere_of(&index, "Acme Mono").count(), 0);
    }

    #[test]
    fn indexes_faces_named_for_another_family_in_family_name_order() {
        let family_of = |named: &&str| vec![named.to_string()];
        let families = |order: [usize; 2]| {
            let all = [
                ("Acme Sans Demi", vec!["Acme Sans"]),
                (
                    "Acme Sans Compressed",
                    vec!["Acme Sans", "Acme Sans Compressed"],
                ),
            ];
            order
                .iter()
                .map(|&i| (all[i].0.to_string(), all[i].1.clone()))
                .collect::<Vec<_>>()
        };
        let expected = vec![
            listed("Acme Sans", "Acme Sans Compressed", 0),
            listed("Acme Sans", "Acme Sans Demi", 0),
        ];
        assert_eq!(
            index_listed_elsewhere(families([0, 1]), family_of),
            expected
        );
        assert_eq!(
            index_listed_elsewhere(families([1, 0]), family_of),
            expected
        );
    }

    fn named(style: &str) -> FaceNames {
        FaceNames {
            legacy_family: None,
            family: None,
            style: Some(style.to_string()),
            instances: Vec::new(),
        }
    }

    #[test]
    fn keeps_a_variable_face_s_default_when_no_instance_names_it() {
        let variable = FaceNames {
            legacy_family: None,
            family: None,
            style: Some("Text".to_string()),
            instances: vec![NamedInstance {
                name: "Display".to_string(),
                weight: Some(400.0),
            }],
        };
        let styles: Vec<String> = listed_faces(&face(400.0, false), &variable)
            .into_iter()
            .map(|listed| listed.style)
            .collect();
        assert_eq!(styles, ["Display", "Text"]);
    }

    #[test]
    fn one_scan_lists_families_and_the_faces_listed_under_another_family() {
        let names = |family: Option<&str>, style: &str| FaceNames {
            legacy_family: None,
            family: family.map(String::from),
            ..named(style)
        };
        let scan = scan_of(vec![
            (
                "Sitka Text".to_string(),
                vec![(face(400.0, false), names(Some("Sitka"), "Text"))],
            ),
            (
                "Sitka Banner".to_string(),
                vec![(face(400.0, false), names(Some("Sitka"), "Banner"))],
            ),
            (
                "Arial".to_string(),
                vec![(face(400.0, false), names(Some("Arial"), "Regular"))],
            ),
        ]);
        let families: Vec<(&str, Vec<&str>)> = scan
            .families
            .iter()
            .map(|(family, faces)| {
                (
                    family.as_str(),
                    faces.iter().map(|face| face.style.as_str()).collect(),
                )
            })
            .collect();
        assert_eq!(
            families,
            vec![
                ("Arial", vec!["Regular"]),
                ("Sitka", vec!["Banner", "Text"])
            ]
        );
        assert_eq!(
            scan.elsewhere,
            vec![
                listed("Sitka", "Sitka Banner", 0),
                listed("Sitka", "Sitka Text", 0)
            ]
        );
    }

    #[test]
    fn lists_faces_under_the_family_their_font_names_once_each() {
        let variable = |listed: &str| {
            let names = FaceNames {
                legacy_family: None,
                family: Some("Segoe UI Variable".to_string()),
                style: Some("Regular".to_string()),
                instances: ["Bold Display", "Regular", "Light Small"]
                    .iter()
                    .map(|name| NamedInstance {
                        name: name.to_string(),
                        weight: None,
                    })
                    .collect(),
            };
            (listed.to_string(), vec![(face(400.0, false), names)])
        };
        let unnamed = (
            "Plain Sans".to_string(),
            vec![(face(400.0, false), named("Book"))],
        );
        let families = families_by_own_name(vec![
            variable("Segoe UI Variable Display"),
            unnamed,
            variable("Segoe UI Variable Text"),
        ]);
        let listed: Vec<(String, Vec<String>)> = families
            .into_iter()
            .map(|(family, faces)| (family, faces.into_iter().map(|face| face.style).collect()))
            .collect();
        assert_eq!(
            listed,
            vec![
                (
                    "Segoe UI Variable".to_string(),
                    vec![
                        "Bold Display".to_string(),
                        "Regular".to_string(),
                        "Light Small".to_string()
                    ]
                ),
                ("Plain Sans".to_string(), vec!["Book".to_string()]),
            ]
        );
    }

    #[test]
    fn lists_a_variable_face_by_its_instances_and_a_static_one_by_its_name() {
        let variable = FaceNames {
            legacy_family: None,
            family: None,
            style: Some("Retina".to_string()),
            instances: vec![NamedInstance {
                name: "Retina".to_string(),
                weight: Some(450.0),
            }],
        };
        assert_eq!(
            listed_faces(&face(400.0, false), &variable),
            [ListedFace {
                style: "Retina".to_string(),
                weight: 450.0,
                italic: false
            }]
        );
        assert_eq!(
            listed_faces(&face(350.0, false), &named("Book")),
            [ListedFace {
                style: "Book".to_string(),
                weight: 350.0,
                italic: false
            }]
        );
        assert_eq!(
            listed_faces(&face(700.0, true), &FaceNames::default()),
            [ListedFace {
                style: "Bold Italic".to_string(),
                weight: 700.0,
                italic: true
            }]
        );
    }
}
