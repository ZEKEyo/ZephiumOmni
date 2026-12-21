//! Zephium Omni: the extensions a Chromium profile keeps in its `Extensions`
//! directory, named as the browser shows them, so each can be fetched again
//! from a store. Nothing is copied from the other browser or installed here:
//! every one still goes through Zephium's own review.

use std::io::Read;
use std::path::Path;

use serde_json::Value;

use crate::ImportError;

/// Extensions listed from one profile.
pub const MAX_EXTENSIONS: usize = 200;
/// Directory entries looked at before giving up on the rest.
const MAX_ENTRIES: usize = 1_000;
const MAX_MANIFEST_BYTES: usize = 1024 * 1024;
const MAX_MESSAGES_BYTES: usize = 4 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 120;
/// Where an extension from the Chrome Web Store asks for its updates.
const CHROME_STORE_UPDATES: &str = "clients2.google.com";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImportedExtension {
    /// The browser's id for it: 32 letters from a to p.
    pub id: String,
    /// As the browser shows it; empty when the package does not say.
    pub name: String,
    /// The Chrome Web Store serves it under the same id. Another store's
    /// extension (Edge's, Opera's) has to be found there by name.
    pub chrome_store: bool,
    /// None when the profile does not record a recognizable preference.
    pub enabled: Option<bool>,
}

pub(crate) fn is_extension_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|byte| (b'a'..=b'p').contains(&byte))
}

/// Every extension of one profile, by name. Themes and apps are left out:
/// Zephium installs neither.
pub(crate) fn list(profile: &Path) -> Result<Vec<ImportedExtension>, ImportError> {
    let entries = match std::fs::read_dir(profile.join("Extensions")) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut found = Vec::new();
    for entry in entries.take(MAX_ENTRIES).filter_map(Result::ok) {
        if found.len() == MAX_EXTENSIONS {
            break;
        }
        let id = entry.file_name().to_string_lossy().into_owned();
        if !is_extension_id(&id) {
            continue;
        }
        if let Some(extension) = newest(&entry.path(), id) {
            found.push(extension);
        }
    }
    if !found.is_empty() {
        for file in ["Secure Preferences", "Preferences"] {
            let Some(prefs) = read_json(&profile.join(file), 16 * 1024 * 1024) else {
                continue;
            };
            let Some(settings) = prefs.pointer("/extensions/settings") else {
                continue;
            };
            for extension in &mut found {
                if extension.enabled.is_none() {
                    extension.enabled = settings.get(&extension.id).and_then(enabled);
                }
            }
        }
    }
    found.sort_by_cached_key(|extension| {
        (
            extension.name.is_empty(),
            extension.name.to_lowercase(),
            extension.id.clone(),
        )
    });
    Ok(found)
}

/// Current Chromium uses disable reasons. Older profiles also record state.
/// A missing reasons key is normal for an enabled installed extension.
fn enabled(entry: &Value) -> Option<bool> {
    let state = match entry.get("state") {
        Some(value) => match value.as_u64()? {
            0 => return Some(false),
            1 => Some(true),
            _ => return None,
        },
        None => None,
    };
    match entry.get("disable_reasons") {
        Some(Value::Array(reasons)) => Some(reasons.is_empty()),
        Some(mask) => Some(mask.as_u64()? == 0),
        None => state.or_else(|| entry.get("manifest")?.as_object().map(|_| true)),
    }
}

/// The newest version the browser unpacked, read from its manifest.
fn newest(dir: &Path, id: String) -> Option<ImportedExtension> {
    let version = std::fs::read_dir(dir)
        .ok()?
        .take(64)
        .filter_map(Result::ok)
        .filter(|entry| entry.path().join("manifest.json").is_file())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .max_by_key(|version| (version_key(version), version.clone()))?;
    let package = dir.join(version);
    let manifest = read_json(&package.join("manifest.json"), MAX_MANIFEST_BYTES)?;
    if manifest.get("theme").is_some() || manifest.get("app").is_some() {
        return None;
    }
    let chrome_store = manifest
        .get("update_url")
        .and_then(Value::as_str)
        .and_then(|update| url::Url::parse(update).ok())
        .is_some_and(|update| {
            update.scheme() == "https" && update.host_str() == Some(CHROME_STORE_UPDATES)
        });
    let name = manifest
        .get("name")
        .and_then(Value::as_str)
        .map(|name| localized(&package, &manifest, name))
        .unwrap_or_default();
    Some(ImportedExtension {
        id,
        name: tidy(&name),
        chrome_store,
        enabled: None,
    })
}

/// `1.10.2_0` sorts after `1.9.8_0`.
fn version_key(version: &str) -> Vec<u64> {
    version
        .split(['.', '_'])
        .map(|part| part.parse().unwrap_or(0))
        .collect()
}

/// A `__MSG_key__` name looked up in the package's default locale, then in
/// English; anything else is the name itself.
fn localized(package: &Path, manifest: &Value, name: &str) -> String {
    let Some(key) = name
        .strip_prefix("__MSG_")
        .and_then(|rest| rest.strip_suffix("__"))
    else {
        return name.to_owned();
    };
    let default = manifest.get("default_locale").and_then(Value::as_str);
    default
        .into_iter()
        .chain(["en", "en_US"])
        .filter(|locale| crate::child(package, locale).is_some())
        .find_map(|locale| {
            let messages = read_json(
                &package.join("_locales").join(locale).join("messages.json"),
                MAX_MESSAGES_BYTES,
            )?;
            // Message names are not case-sensitive.
            messages
                .as_object()?
                .iter()
                .find(|(name, _)| name.eq_ignore_ascii_case(key))?
                .1
                .get("message")?
                .as_str()
                .map(str::to_owned)
        })
        .unwrap_or_default()
}

/// One line, short enough for a row.
fn tidy(name: &str) -> String {
    let words: Vec<&str> = name.split_whitespace().collect();
    words.join(" ").chars().take(MAX_NAME_CHARS).collect()
}

fn read_json(path: &Path, limit: usize) -> Option<Value> {
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .ok()?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > limit {
        return None;
    }
    let text = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    serde_json::from_slice(text).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const STORE: &str = "https://clients2.google.com/service/update2/crx";

    fn package(profile: &Path, id: &str, version: &str, manifest: &str) -> std::path::PathBuf {
        let dir = profile.join("Extensions").join(id).join(version);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("manifest.json"), manifest).unwrap();
        dir
    }

    #[test]
    fn lists_each_extension_by_the_name_the_browser_shows() {
        let home = tempfile::tempdir().unwrap();
        let profile = home.path();
        let a = "a".repeat(32);
        let b = "b".repeat(32);
        package(
            profile,
            &b,
            "2.0.0_0",
            &format!(r#"{{"name":"Zeta","update_url":"{STORE}"}}"#),
        );
        let localized = package(
            profile,
            &a,
            "1.0_0",
            &format!(
                r#"{{"name":"__MSG_extName__","default_locale":"en_US","update_url":"{STORE}"}}"#
            ),
        );
        let locale = localized.join("_locales").join("en_US");
        std::fs::create_dir_all(&locale).unwrap();
        std::fs::write(
            locale.join("messages.json"),
            "\u{feff}{\"EXTNAME\":{\"message\":\"  Alpha\\n Blocker \"}}",
        )
        .unwrap();

        let listed = list(profile).unwrap();

        assert_eq!(
            listed,
            vec![
                ImportedExtension {
                    id: a,
                    name: "Alpha Blocker".into(),
                    chrome_store: true,
                    enabled: None,
                },
                ImportedExtension {
                    id: b,
                    name: "Zeta".into(),
                    chrome_store: true,
                    enabled: None,
                },
            ]
        );
    }

    #[test]
    fn reads_the_newest_version_the_browser_unpacked() {
        let home = tempfile::tempdir().unwrap();
        let id = "c".repeat(32);
        package(home.path(), &id, "1.9.8_0", r#"{"name":"Old"}"#);
        package(home.path(), &id, "1.10.2_0", r#"{"name":"New"}"#);

        let listed = list(home.path()).unwrap();

        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "New");
    }

    #[test]
    fn leaves_out_themes_apps_and_what_is_not_an_extension() {
        let home = tempfile::tempdir().unwrap();
        let profile = home.path();
        package(profile, &"d".repeat(32), "1_0", r#"{"name":"Dark","theme":{}}"#);
        package(profile, &"e".repeat(32), "1_0", r#"{"name":"Payments","app":{}}"#);
        package(profile, "Temp", "1_0", r#"{"name":"Unpacking"}"#);
        package(profile, &"z".repeat(32), "1_0", r#"{"name":"Not an id"}"#);
        package(profile, &"f".repeat(32), "1_0", "{ not json");
        let big = format!(r#"{{"name":"{}"}}"#, "x".repeat(MAX_MANIFEST_BYTES));
        package(profile, &"g".repeat(32), "1_0", &big);

        assert!(list(profile).unwrap().is_empty());
    }

    #[test]
    fn marks_what_another_store_serves() {
        let home = tempfile::tempdir().unwrap();
        let id = "h".repeat(32);
        package(
            home.path(),
            &id,
            "1_0",
            r#"{"name":"Edge only","update_url":"https://edge.microsoft.com/extensionwebstorebase/v1/crx"}"#,
        );

        let listed = list(home.path()).unwrap();

        assert_eq!(
            listed,
            vec![ImportedExtension {
                id,
                name: "Edge only".into(),
                chrome_store: false,
                enabled: None,
            }]
        );
    }

    #[test]
    fn an_unknown_message_leaves_the_name_empty_and_last() {
        let home = tempfile::tempdir().unwrap();
        let unnamed = "i".repeat(32);
        let named = "j".repeat(32);
        package(home.path(), &unnamed, "1_0", r#"{"name":"__MSG_missing__"}"#);
        package(home.path(), &named, "1_0", r#"{"name":"Named"}"#);

        let listed = list(home.path()).unwrap();

        assert_eq!(listed[0].id, named);
        assert_eq!(listed[1].id, unnamed);
        assert_eq!(listed[1].name, "");
    }

    #[test]
    fn reads_enabled_state_from_the_selected_profile() {
        let home = tempfile::tempdir().unwrap();
        let profile = home.path();
        let a = "a".repeat(32);
        let b = "b".repeat(32);
        for id in [&a, &b] {
            package(profile, id, "1_0", r#"{"name":"Test"}"#);
        }
        let secure = serde_json::json!({"extensions":{"settings":{
            (a.clone()): {"disable_reasons":[1]}
        }}});
        let prefs = serde_json::json!({"extensions":{"settings":{
            (a): {"state":1}, (b): {"disable_reasons":[]}
        }}});
        std::fs::write(profile.join("Secure Preferences"), secure.to_string()).unwrap();
        std::fs::write(profile.join("Preferences"), prefs.to_string()).unwrap();
        let listed = list(profile).unwrap();
        assert_eq!(listed[0].enabled, Some(false));
        assert_eq!(listed[1].enabled, Some(true));
    }

    #[test]
    fn handles_legacy_and_unrecognized_extension_preferences() {
        use serde_json::json;
        assert_eq!(enabled(&json!({"state":0})), Some(false));
        assert_eq!(enabled(&json!({"state":1})), Some(true));
        assert_eq!(enabled(&json!({"disable_reasons":4})), Some(false));
        assert_eq!(enabled(&json!({"manifest":{"name":"Test"}})), Some(true));
        assert_eq!(enabled(&json!({"disable_reasons":"bad"})), None);
        assert_eq!(enabled(&json!({})), None);
    }

    #[test]
    fn a_profile_without_extensions_has_none() {
        let home = tempfile::tempdir().unwrap();
        assert!(list(home.path()).unwrap().is_empty());
    }
}
