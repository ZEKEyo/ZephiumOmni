//! Zephium Omni: a backup the person carries to another computer or a fresh
//! install, with bookmarks, history, settings and the list of extensions in
//! one file. This holds the file's shape and its bounds; locking it with a
//! password, asking where it goes and putting it back belong to the desktop.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use crate::bookmarks::{BookmarkNode, ImportNode, MAX_BOOKMARKS, MAX_DEPTH};
use crate::export::MAX_EXPORT_VISITS;
use crate::ports::store::{HistoryVisit, ImportedVisit};

/// Names a file as a Zephium backup, whatever it is called.
pub const FORMAT: &str = "zephium-backup";
/// The layout this build writes, and the newest it reads.
pub const VERSION: u32 = 1;
/// The largest backup file read, locked or not.
pub const MAX_FILE_BYTES: u64 = 192 * 1024 * 1024;
/// Extensions one backup lists.
pub const MAX_EXTENSIONS: usize = 256;
/// Settings one backup carries; keys this build does not know are ignored.
pub const MAX_SETTINGS: usize = 1024;

/// Settings a backup leaves behind: what belongs to this install rather than
/// to the person (first-run state, notices already seen), the toolbar order,
/// which names this profile's own extension installs, and screenshots for
/// Work, which are asked for again.
pub const NOT_CARRIED: &[&str] = &[
    "onboarding",
    "notice.seen-version",
    "notice.security-dismissed",
    "ui.extension-order",
    "work.screenshots",
];

/// Whether a backup takes this setting along and puts it back.
pub fn carried(key: &str) -> bool {
    crate::preferences::KEYS.contains(&key) && !NOT_CARRIED.contains(&key)
}

/// One bookmark: a link when it has an address, else a folder.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mark {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Mark>,
}

/// One visit to a page.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Visit {
    pub url: String,
    pub title: String,
    /// Seconds since the epoch.
    pub at: i64,
}

impl From<&HistoryVisit> for Visit {
    fn from(visit: &HistoryVisit) -> Self {
        Self {
            url: visit.url.clone(),
            title: visit.title.clone(),
            at: visit.visited_at,
        }
    }
}

/// An installed extension, to fetch again from the Chrome Web Store.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Extension {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    /// Installed from the Chrome Web Store, which lists it under `id`;
    /// otherwise it came from a folder and is found there by name.
    pub store: bool,
}

/// The parts of a backup the profile's own store holds, read by the shell.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stored {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmarks: Option<Vec<Mark>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history: Option<Vec<Visit>>,
}

/// A whole backup. A part the person left out is absent rather than empty.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Backup {
    pub format: String,
    pub version: u32,
    /// Seconds since the epoch.
    pub created_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmarks: Option<Vec<Mark>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history: Option<Vec<Visit>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settings: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extensions: Option<Vec<Extension>>,
}

impl Backup {
    pub fn new(created_at: i64) -> Self {
        Self {
            format: FORMAT.into(),
            version: VERSION,
            created_at,
            bookmarks: None,
            history: None,
            settings: None,
            extensions: None,
        }
    }

    /// Whether this build can put the backup back: its own format, no newer
    /// than this build, and within every bound a backup it writes keeps.
    pub fn readable(&self) -> bool {
        self.format == FORMAT
            && (1..=VERSION).contains(&self.version)
            && self
                .bookmarks
                .as_deref()
                .is_none_or(|marks| within(marks, 0, &mut 0))
            && self
                .history
                .as_ref()
                .is_none_or(|visits| visits.len() <= MAX_EXPORT_VISITS)
            && self
                .settings
                .as_ref()
                .is_none_or(|settings| settings.len() <= MAX_SETTINGS)
            && self
                .extensions
                .as_ref()
                .is_none_or(|list| list.len() <= MAX_EXTENSIONS)
    }

    /// The settings this build would put back, in key order.
    pub fn carried_settings(&self) -> impl Iterator<Item = (&str, &str)> {
        self.settings
            .iter()
            .flatten()
            .filter(|(key, _)| carried(key))
            .map(|(key, value)| (key.as_str(), value.as_str()))
    }
}

/// Folders no deeper than a store keeps, links with no children, and no more
/// nodes than one profile holds.
fn within(marks: &[Mark], depth: usize, count: &mut usize) -> bool {
    marks.iter().all(|mark| {
        *count += 1;
        *count <= MAX_BOOKMARKS as usize
            && match mark.url {
                Some(_) => mark.children.is_empty(),
                None => depth < MAX_DEPTH && within(&mark.children, depth + 1, count),
            }
    })
}

/// The bookmark tree from every node in sibling order, as an export reads it.
/// A node whose folder is missing is left out, as are folders past the depth
/// a store keeps.
pub fn marks(nodes: &[BookmarkNode]) -> Vec<Mark> {
    let mut children: HashMap<Option<i64>, Vec<&BookmarkNode>> = HashMap::new();
    for node in nodes {
        children.entry(node.parent).or_default().push(node);
    }
    level(&children, None, 0)
}

fn level(
    children: &HashMap<Option<i64>, Vec<&BookmarkNode>>,
    parent: Option<i64>,
    depth: usize,
) -> Vec<Mark> {
    children
        .get(&parent)
        .into_iter()
        .flatten()
        .filter_map(|node| match &node.url {
            Some(url) => Some(Mark {
                title: node.title.clone(),
                url: Some(url.clone()),
                children: Vec::new(),
            }),
            None if depth < MAX_DEPTH => Some(Mark {
                title: node.title.clone(),
                url: None,
                children: level(children, Some(node.id), depth + 1),
            }),
            None => None,
        })
        .collect()
}

/// Bookmarks as an import merges them: matched folders are reused and an
/// address already in its folder is skipped, so restoring twice adds nothing.
pub fn import_nodes(marks: &[Mark]) -> Vec<ImportNode> {
    marks
        .iter()
        .map(|mark| match &mark.url {
            Some(url) => ImportNode::Link {
                title: mark.title.clone(),
                url: url.clone(),
            },
            None => ImportNode::Folder {
                title: mark.title.clone(),
                children: import_nodes(&mark.children),
            },
        })
        .collect()
}

/// Links in a tree, through its folders.
pub fn links(marks: &[Mark]) -> u32 {
    marks
        .iter()
        .map(|mark| match mark.url {
            Some(_) => 1,
            None => links(&mark.children),
        })
        .fold(0u32, u32::saturating_add)
}

/// Visits as a history import adds them; one already kept is skipped.
pub fn imported_visits(visits: &[Visit]) -> Vec<ImportedVisit> {
    visits
        .iter()
        .map(|visit| ImportedVisit {
            url: visit.url.clone(),
            title: visit.title.clone(),
            visited_at: visit.at,
        })
        .collect()
}

/// The day a backup was made, `2026-12-21`, for its file name.
pub fn day(seconds: i64) -> String {
    let mut stamp = crate::export::utc(seconds);
    stamp.truncate(10);
    stamp
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: i64, parent: Option<i64>, url: Option<&str>, title: &str) -> BookmarkNode {
        BookmarkNode {
            id,
            parent,
            url: url.map(Into::into),
            title: title.into(),
            children: 0,
        }
    }

    fn link(title: &str, url: &str) -> Mark {
        Mark {
            title: title.into(),
            url: Some(url.into()),
            children: Vec::new(),
        }
    }

    fn folder(title: &str, children: Vec<Mark>) -> Mark {
        Mark {
            title: title.into(),
            url: None,
            children,
        }
    }

    #[test]
    fn the_bookmark_tree_keeps_folders_and_sibling_order() {
        let nodes = [
            node(1, None, Some("https://a.example/"), "A"),
            node(2, None, None, "Folder"),
            node(3, Some(2), Some("https://b.example/"), "B"),
            node(4, Some(2), None, "Inner"),
            node(5, Some(4), Some("https://c.example/"), "C"),
            node(6, Some(99), Some("https://lost.example/"), "Lost"),
        ];
        let tree = marks(&nodes);
        assert_eq!(
            tree,
            [
                link("A", "https://a.example/"),
                folder(
                    "Folder",
                    vec![
                        link("B", "https://b.example/"),
                        folder("Inner", vec![link("C", "https://c.example/")]),
                    ],
                ),
            ]
        );
        assert_eq!(links(&tree), 3);
        assert_eq!(
            import_nodes(&tree)[1],
            ImportNode::Folder {
                title: "Folder".into(),
                children: vec![
                    ImportNode::Link {
                        title: "B".into(),
                        url: "https://b.example/".into(),
                    },
                    ImportNode::Folder {
                        title: "Inner".into(),
                        children: vec![ImportNode::Link {
                            title: "C".into(),
                            url: "https://c.example/".into(),
                        }],
                    },
                ],
            }
        );
    }

    #[test]
    fn a_backup_round_trips_through_its_file() {
        let mut backup = Backup::new(1_766_300_000);
        backup.bookmarks = Some(vec![folder("F", vec![link("A", "https://a.example/")])]);
        backup.history = Some(vec![Visit {
            url: "https://a.example/".into(),
            title: "A".into(),
            at: 1_766_200_000,
        }]);
        backup.settings = Some(BTreeMap::from([("appearance".into(), "dark".into())]));
        backup.extensions = Some(vec![Extension {
            id: "cjpalhdlnbpafiamejdnhcphjbkeiagm".into(),
            name: "uBlock Origin".into(),
            enabled: true,
            store: true,
        }]);
        let text = serde_json::to_string(&backup).unwrap();
        let read: Backup = serde_json::from_str(&text).unwrap();
        assert_eq!(read, backup);
        assert!(read.readable());
        assert_eq!(
            imported_visits(read.history.as_deref().unwrap()),
            [ImportedVisit {
                url: "https://a.example/".into(),
                title: "A".into(),
                visited_at: 1_766_200_000,
            }]
        );
        // A part left out stays out of the file.
        let empty = serde_json::to_string(&Backup::new(1)).unwrap();
        assert_eq!(
            empty,
            r#"{"format":"zephium-backup","version":1,"created_at":1}"#
        );
    }

    #[test]
    fn only_backups_this_build_can_hold_are_readable() {
        let mut other = Backup::new(1);
        other.format = "something-else".into();
        assert!(!other.readable());
        let mut newer = Backup::new(1);
        newer.version = VERSION + 1;
        assert!(!newer.readable());
        let mut deep = folder("leaf", Vec::new());
        for _ in 0..=MAX_DEPTH {
            deep = folder("F", vec![deep]);
        }
        let mut too_deep = Backup::new(1);
        too_deep.bookmarks = Some(vec![deep]);
        assert!(!too_deep.readable());
        let mut odd_link = Backup::new(1);
        odd_link.bookmarks = Some(vec![Mark {
            title: "A".into(),
            url: Some("https://a.example/".into()),
            children: vec![link("B", "https://b.example/")],
        }]);
        assert!(!odd_link.readable());
        let mut crowded = Backup::new(1);
        crowded.bookmarks = Some(vec![
            link("A", "https://a.example/");
            MAX_BOOKMARKS as usize + 1
        ]);
        assert!(!crowded.readable());
        let mut many = Backup::new(1);
        many.extensions = Some(vec![
            Extension {
                id: "a".repeat(32),
                name: String::new(),
                enabled: true,
                store: true,
            };
            MAX_EXTENSIONS + 1
        ]);
        assert!(!many.readable());
    }

    #[test]
    fn settings_tied_to_this_install_stay_behind() {
        let mut backup = Backup::new(1);
        backup.settings = Some(BTreeMap::from([
            ("appearance".into(), "dark".into()),
            ("onboarding".into(), "done".into()),
            ("ui.extension-order".into(), String::new()),
            ("unknown.key".into(), "x".into()),
        ]));
        assert_eq!(
            backup.carried_settings().collect::<Vec<_>>(),
            [("appearance", "dark")]
        );
        for key in NOT_CARRIED {
            assert!(crate::preferences::KEYS.contains(key), "{key}");
        }
    }

    #[test]
    fn the_file_day_is_the_utc_date() {
        assert_eq!(day(0), "1970-01-01");
        assert_eq!(day(1_766_300_000), "2025-12-21");
    }
}
