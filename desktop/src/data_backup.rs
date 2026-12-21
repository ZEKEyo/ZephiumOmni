//! Zephium Omni: backing the browser up to one file and putting it back. The
//! shell reads the focused profile's bookmarks and history; settings and the
//! extensions list are read here. A password locks the file with AES-256-GCM
//! under a key PBKDF2 draws from it. Restoring goes through the import path,
//! which skips what the profile already has, and settings go through the
//! same checks a settings row gets.

use super::*;
use base64::Engine as _;
use ring::aead;
use ring::rand::SecureRandom as _;
use std::collections::BTreeMap;
use zephium_core::backup::Backup;
use zephium_core::export::{ExportKind, ExportRefusal};

use crate::browser_import::ImportExtensionView;
use crate::data_export::ExportOutcomeView;

/// One backup is made, opened or restored at a time.
static ADMISSION: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
/// Reading every visit, or writing them back, can take a while.
const DEADLINE: std::time::Duration = std::time::Duration::from_secs(120);
const MAX_PASSWORD_BYTES: usize = 1024;
const SALT_BYTES: usize = 16;
/// Rounds new files use: OWASP's floor for PBKDF2-HMAC-SHA256.
const ITERATIONS: u32 = 600_000;
/// Rounds a file may ask for. The ceiling keeps a file from tying the
/// machine up; files this build writes always use [`ITERATIONS`].
const MIN_ITERATIONS: u32 = 1_000;
const MAX_ITERATIONS: u32 = 10_000_000;
/// Binds the sealed bytes to this format.
const SEALED_FOR: &[u8] = b"zephium-backup 1";
const FILE_EXTENSION: &str = "zephium-backup";
/// Where restored bookmarks would go if any were not on the top level; a
/// backup keeps its whole tree there, so this folder is never made.
const RESTORED_FOLDER: &str = "Restored from backup";

/// The parts of a backup the person chose.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, specta::Type, PartialEq, Eq)]
pub(crate) struct BackupPartsView {
    bookmarks: bool,
    history: bool,
    settings: bool,
    extensions: bool,
}

impl BackupPartsView {
    fn any(self) -> bool {
        self.bookmarks || self.history || self.settings || self.extensions
    }
}

/// What a backup holds, for the person to choose from before restoring.
#[derive(Clone, Debug, Serialize, Deserialize, specta::Type)]
pub(crate) struct BackupContentsView {
    /// When it was made: seconds since the epoch, as a decimal string.
    created_at: String,
    /// Links, when it holds bookmarks.
    bookmarks: Option<u32>,
    /// Visits, when it holds history.
    history: Option<u32>,
    /// Settings this build would put back, when it holds settings.
    settings: Option<u32>,
    /// Extensions to fetch again from the Chrome Web Store, when it lists them.
    extensions: Option<Vec<ImportExtensionView>>,
}

#[derive(Clone, Debug, Serialize, Deserialize, specta::Type)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(crate) enum BackupOpenView {
    Opened {
        contents: BackupContentsView,
    },
    /// Locked with a password, which `backup_unlock` takes.
    Locked,
    /// The password did not open it.
    WrongPassword,
    /// The person closed the file dialog.
    Cancelled,
    /// Not a Zephium backup, damaged, too large or from a newer Zephium.
    Unreadable,
}

/// What a restore put back. A part not asked for, or not in the backup, is
/// absent.
#[derive(Clone, Debug, Serialize, Deserialize, specta::Type)]
pub(crate) struct BackupRestoreView {
    /// Links added; ones the profile already had are skipped.
    bookmarks: Option<u32>,
    /// Visits added; ones already kept are skipped.
    history: Option<u32>,
    /// Settings handed over to apply.
    settings: Option<u32>,
    /// Some of what was asked for could not be put back.
    incomplete: bool,
}

/// The outside of every backup file. A plain file is the backup itself; a
/// locked one holds only the sealed backup.
#[derive(Serialize, Deserialize)]
struct Envelope {
    format: String,
    version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    locked: Option<Locked>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Locked {
    /// PBKDF2-HMAC-SHA256 rounds that drew the key from the password.
    iterations: u32,
    salt: String,
    nonce: String,
    /// The plain backup sealed with AES-256-GCM, in base64.
    data: String,
}

enum Opened {
    Locked(Locked),
    Ready(Box<Backup>),
}

/// The backup chosen for restoring, held from opening it until it is put
/// back or let go.
#[derive(Default)]
pub(crate) struct BackupFiles {
    opened: std::sync::Mutex<Option<Opened>>,
}

impl BackupFiles {
    fn put(&self, opened: Option<Opened>) {
        *self
            .opened
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = opened;
    }

    fn take(&self) -> Option<Opened> {
        self.opened
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take()
    }
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs() as i64)
}

fn password_allowed(password: &str) -> bool {
    !password.is_empty() && bounded(password, MAX_PASSWORD_BYTES)
}

/// Backs up the focused profile's chosen parts and asks where to save the
/// file. A password locks it.
#[tauri::command]
#[specta::specta]
pub(crate) async fn backup_save(
    caller: WebviewWindow,
    app: tauri::AppHandle,
    parts: BackupPartsView,
    password: Option<String>,
) -> ExportOutcomeView {
    use tauri_plugin_dialog::DialogExt;
    if !authorize(&caller, CallerPolicy::Main, "backup_save")
        || shutdown_started(&app)
        || !parts.any()
        || password.as_deref().is_some_and(|password| !password_allowed(password))
    {
        return ExportOutcomeView::Failed;
    }
    let Ok(_permit) = ADMISSION.try_acquire() else {
        return ExportOutcomeView::Failed;
    };
    let now = unix_now();
    let mut made = Backup::new(now);
    if parts.bookmarks || parts.history {
        match stored(&app, parts).await {
            Ok(stored) => {
                made.bookmarks = stored.bookmarks;
                made.history = stored.history;
            }
            Err(Some(ExportRefusal::Private)) => return ExportOutcomeView::Private,
            Err(_) => return ExportOutcomeView::Failed,
        }
    }
    if parts.settings {
        let Some(settings) = tauri::async_runtime::spawn_blocking(settings)
            .await
            .ok()
            .flatten()
        else {
            return ExportOutcomeView::Failed;
        };
        made.settings = Some(settings);
    }
    if parts.extensions {
        let Some(extensions) = crate::webext::backup_list(&app).await else {
            return ExportOutcomeView::Failed;
        };
        made.extensions = Some(extensions);
    }
    let bytes = match tauri::async_runtime::spawn_blocking(move || {
        file_bytes(&made, password.as_deref(), ITERATIONS)
    })
    .await
    {
        Ok(Some(bytes)) => bytes,
        _ => return ExportOutcomeView::Failed,
    };
    let name = format!(
        "Zephium backup {}.{FILE_EXTENSION}",
        zephium_core::backup::day(now)
    );
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_file_name(name)
            .add_filter("Zephium backup", &[FILE_EXTENSION])
            .blocking_save_file()
    })
    .await
    .ok()
    .flatten();
    let Some(path) = picked.and_then(|picked| picked.into_path().ok()) else {
        return ExportOutcomeView::Cancelled;
    };
    match tauri::async_runtime::spawn_blocking(move || {
        crate::data_export::write_export(&path, bytes.as_slice())
    })
    .await
    {
        Ok(Ok(())) => ExportOutcomeView::Saved,
        _ => ExportOutcomeView::Failed,
    }
}

/// The focused profile's bookmarks and history, as the shell reads them;
/// the refusal when it gave one.
async fn stored(
    app: &tauri::AppHandle,
    parts: BackupPartsView,
) -> Result<zephium_core::backup::Stored, Option<ExportRefusal>> {
    let Some(shell) = app.try_state::<Handle>() else {
        return Err(None);
    };
    let shell = shell.inner().clone();
    let (send, receive) = tokio::sync::oneshot::channel();
    if !shell.dispatch(Command::Export {
        kind: ExportKind::Backup {
            bookmarks: parts.bookmarks,
            history: parts.history,
        },
        done: zephium_app::ExportCompletion::new(move |reply| {
            let _ = send.send(reply);
        }),
    }) {
        return Err(None);
    }
    let text = match tokio::time::timeout(DEADLINE, receive).await {
        Ok(Ok(Ok(text))) => text,
        Ok(Ok(Err(refusal))) => return Err(Some(refusal)),
        _ => return Err(None),
    };
    tauri::async_runtime::spawn_blocking(move || {
        serde_json::from_str::<zephium_core::backup::Stored>(&text).ok()
    })
    .await
    .ok()
    .flatten()
    .ok_or(None)
}

/// Every setting a backup carries that this install has set; None when the
/// settings cannot be read.
fn settings() -> Option<BTreeMap<String, String>> {
    let store = APP_STORE.get()?;
    Some(
        SETTING_KEYS
            .iter()
            .filter(|key| zephium_core::backup::carried(key))
            .filter_map(|key| {
                store
                    .app_setting(key)
                    .map(|value| ((*key).to_owned(), value))
            })
            .collect(),
    )
}

/// Asks for a backup file and reads it, holding it for `backup_restore`.
#[tauri::command]
#[specta::specta]
pub(crate) async fn backup_open(caller: WebviewWindow, app: tauri::AppHandle) -> BackupOpenView {
    use tauri_plugin_dialog::DialogExt;
    if !authorize(&caller, CallerPolicy::Main, "backup_open") || shutdown_started(&app) {
        return BackupOpenView::Unreadable;
    }
    let Ok(_permit) = ADMISSION.try_acquire() else {
        return BackupOpenView::Unreadable;
    };
    let Some(files) = app.try_state::<BackupFiles>() else {
        return BackupOpenView::Unreadable;
    };
    files.put(None);
    let dialog = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        dialog
            .dialog()
            .file()
            .add_filter("Zephium backup", &[FILE_EXTENSION, "json"])
            .blocking_pick_file()
    })
    .await
    .ok()
    .flatten();
    let Some(path) = picked.and_then(|picked| picked.into_path().ok()) else {
        return BackupOpenView::Cancelled;
    };
    let Some(opened) = tauri::async_runtime::spawn_blocking(move || read_path(&path))
        .await
        .ok()
        .flatten()
    else {
        return BackupOpenView::Unreadable;
    };
    let view = match &opened {
        Opened::Locked(_) => BackupOpenView::Locked,
        Opened::Ready(backup) => BackupOpenView::Opened {
            contents: contents(backup),
        },
    };
    files.put(Some(opened));
    view
}

/// Opens the held backup with its password. A wrong one keeps it held for
/// another try.
#[tauri::command]
#[specta::specta]
pub(crate) async fn backup_unlock(
    caller: WebviewWindow,
    app: tauri::AppHandle,
    password: String,
) -> BackupOpenView {
    if !authorize(&caller, CallerPolicy::Main, "backup_unlock") || shutdown_started(&app) {
        return BackupOpenView::Unreadable;
    }
    if !password_allowed(&password) {
        return BackupOpenView::WrongPassword;
    }
    let Ok(_permit) = ADMISSION.try_acquire() else {
        return BackupOpenView::Unreadable;
    };
    let Some(files) = app.try_state::<BackupFiles>() else {
        return BackupOpenView::Unreadable;
    };
    let locked = match files.take() {
        Some(Opened::Locked(locked)) => locked,
        other => {
            files.put(other);
            return BackupOpenView::Unreadable;
        }
    };
    let held = locked.clone();
    let opened = tauri::async_runtime::spawn_blocking(move || {
        unlock(&held, &password).map(|bytes| plain(&bytes))
    })
    .await
    .ok()
    .flatten();
    match opened {
        None => {
            files.put(Some(Opened::Locked(locked)));
            BackupOpenView::WrongPassword
        }
        // The password was right, but what it opened is no backup this
        // build can put back.
        Some(None) => BackupOpenView::Unreadable,
        Some(Some(backup)) => {
            let view = BackupOpenView::Opened {
                contents: contents(&backup),
            };
            files.put(Some(Opened::Ready(Box::new(backup))));
            view
        }
    }
}

/// Puts the chosen parts of the held backup into the focused profile and
/// lets go of it. None when no opened backup is held.
#[tauri::command]
#[specta::specta]
pub(crate) async fn backup_restore(
    caller: WebviewWindow,
    app: tauri::AppHandle,
    parts: BackupPartsView,
) -> Option<BackupRestoreView> {
    if !authorize(&caller, CallerPolicy::Main, "backup_restore")
        || shutdown_started(&app)
        || !parts.any()
    {
        return None;
    }
    let _permit = ADMISSION.try_acquire().ok()?;
    let held = match app.try_state::<BackupFiles>()?.take() {
        Some(Opened::Ready(held)) => held,
        _ => return None,
    };
    let mut view = BackupRestoreView {
        bookmarks: None,
        history: None,
        settings: None,
        incomplete: false,
    };
    let marks = held.bookmarks.as_deref().filter(|_| parts.bookmarks);
    let visits = held.history.as_deref().filter(|_| parts.history);
    if marks.is_some() || visits.is_some() {
        match destination(&app).await {
            None => view.incomplete = true,
            Some(destination) => {
                if let Some(marks) = marks {
                    let work = zephium_app::ImportWork::Bookmarks {
                        folder: RESTORED_FOLDER.into(),
                        bar: zephium_core::backup::import_nodes(marks),
                        nodes: Vec::new(),
                    };
                    match crate::browser_import::write(&app, destination, work).await {
                        Some((added, partial)) => {
                            view.bookmarks = Some(added);
                            view.incomplete |= partial;
                        }
                        None => view.incomplete = true,
                    }
                }
                if let Some(visits) = visits {
                    let mut added = 0u32;
                    for chunk in visits.chunks(zephium_core::ports::store::MAX_IMPORTED_VISITS) {
                        let work = zephium_app::ImportWork::History(
                            zephium_core::backup::imported_visits(chunk),
                        );
                        match crate::browser_import::write(&app, destination, work).await {
                            Some((count, partial)) => {
                                added = added.saturating_add(count);
                                view.incomplete |= partial;
                            }
                            None => {
                                view.incomplete = true;
                                break;
                            }
                        }
                    }
                    view.history = Some(added);
                }
            }
        }
    }
    if parts.settings && held.settings.is_some() {
        let Some(shell) = app.try_state::<Handle>() else {
            view.incomplete = true;
            return Some(view);
        };
        let mut applied = 0u32;
        for (key, value) in held.carried_settings() {
            if crate::apply_setting(&app, &shell, key.to_owned(), value.to_owned()).accepted {
                applied = applied.saturating_add(1);
            } else {
                view.incomplete = true;
            }
        }
        view.settings = Some(applied);
    }
    Some(view)
}

/// Lets go of the held backup.
#[tauri::command]
#[specta::specta]
pub(crate) fn backup_close(caller: WebviewWindow, app: tauri::AppHandle) -> bool {
    if !authorize(&caller, CallerPolicy::Main, "backup_close") {
        return false;
    }
    app.try_state::<BackupFiles>()
        .inspect(|files| files.put(None))
        .is_some()
}

async fn destination(app: &tauri::AppHandle) -> Option<zephium_app::ImportDestination> {
    let shell = app.try_state::<Handle>()?.inner().clone();
    let (send, receive) = tokio::sync::oneshot::channel();
    if !shell.dispatch(Command::ImportDestination {
        done: zephium_app::ImportDestinationCompletion::new(move |destination| {
            let _ = send.send(destination);
        }),
    }) {
        return None;
    }
    tokio::time::timeout(DEADLINE, receive)
        .await
        .ok()?
        .ok()
        .flatten()
}

fn contents(backup: &Backup) -> BackupContentsView {
    let count = |len: usize| u32::try_from(len).unwrap_or(u32::MAX);
    BackupContentsView {
        created_at: backup.created_at.to_string(),
        bookmarks: backup
            .bookmarks
            .as_deref()
            .map(zephium_core::backup::links),
        history: backup.history.as_ref().map(|visits| count(visits.len())),
        settings: backup
            .settings
            .as_ref()
            .map(|_| count(backup.carried_settings().count())),
        extensions: backup.extensions.as_ref().map(|list| {
            list.iter()
                .map(|extension| {
                    ImportExtensionView::listed(
                        extension.id.clone(),
                        extension.name.clone(),
                        extension.store && store_id(&extension.id),
                        extension.enabled,
                    )
                })
                .collect()
        }),
    }
}

/// A Chrome Web Store id: 32 letters from a to p.
fn store_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|byte| (b'a'..=b'p').contains(&byte))
}

/// The file's bytes: the backup itself, or its envelope locked with
/// `password`.
fn file_bytes(backup: &Backup, password: Option<&str>, iterations: u32) -> Option<Vec<u8>> {
    let plain = serde_json::to_vec(backup).ok()?;
    let Some(password) = password else {
        return Some(plain);
    };
    serde_json::to_vec(&Envelope {
        format: zephium_core::backup::FORMAT.into(),
        version: zephium_core::backup::VERSION,
        locked: Some(lock(plain, password, iterations)?),
    })
    .ok()
}

fn read_path(path: &std::path::Path) -> Option<Opened> {
    use std::io::Read as _;
    let limit = zephium_core::backup::MAX_FILE_BYTES;
    let file = std::fs::File::open(path).ok()?;
    if file.metadata().ok()?.len() > limit {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > limit {
        return None;
    }
    read_file(&bytes)
}

/// What a file holds: a backup this build can put back, or a locked one.
fn read_file(bytes: &[u8]) -> Option<Opened> {
    let envelope: Envelope = serde_json::from_slice(bytes).ok()?;
    if envelope.format != zephium_core::backup::FORMAT
        || !(1..=zephium_core::backup::VERSION).contains(&envelope.version)
    {
        return None;
    }
    match envelope.locked {
        Some(locked) => Some(Opened::Locked(locked)),
        None => plain(bytes).map(|backup| Opened::Ready(Box::new(backup))),
    }
}

fn plain(bytes: &[u8]) -> Option<Backup> {
    serde_json::from_slice::<Backup>(bytes)
        .ok()
        .filter(Backup::readable)
}

fn key(password: &str, salt: &[u8], iterations: u32) -> Option<aead::LessSafeKey> {
    let rounds = std::num::NonZeroU32::new(iterations)?;
    let mut bytes = [0u8; 32];
    ring::pbkdf2::derive(
        ring::pbkdf2::PBKDF2_HMAC_SHA256,
        rounds,
        salt,
        password.as_bytes(),
        &mut bytes,
    );
    let key = aead::UnboundKey::new(&aead::AES_256_GCM, &bytes).ok();
    bytes.fill(0);
    key.map(aead::LessSafeKey::new)
}

fn lock(mut data: Vec<u8>, password: &str, iterations: u32) -> Option<Locked> {
    let random = ring::rand::SystemRandom::new();
    let mut salt = [0u8; SALT_BYTES];
    let mut nonce = [0u8; aead::NONCE_LEN];
    random.fill(&mut salt).ok()?;
    random.fill(&mut nonce).ok()?;
    key(password, &salt, iterations)?
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(SEALED_FOR),
            &mut data,
        )
        .ok()?;
    let codec = base64::engine::general_purpose::STANDARD;
    Some(Locked {
        iterations,
        salt: codec.encode(salt),
        nonce: codec.encode(nonce),
        data: codec.encode(&data),
    })
}

/// The plain backup, or None when the password is wrong or the file was
/// changed.
fn unlock(locked: &Locked, password: &str) -> Option<Vec<u8>> {
    if !(MIN_ITERATIONS..=MAX_ITERATIONS).contains(&locked.iterations) {
        return None;
    }
    let codec = base64::engine::general_purpose::STANDARD;
    let salt = codec
        .decode(&locked.salt)
        .ok()
        .filter(|salt| salt.len() == SALT_BYTES)?;
    let nonce: [u8; aead::NONCE_LEN] = codec.decode(&locked.nonce).ok()?.try_into().ok()?;
    let mut data = codec.decode(&locked.data).ok()?;
    let plain = key(password, &salt, locked.iterations)?
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(SEALED_FOR),
            &mut data,
        )
        .ok()?
        .len();
    data.truncate(plain);
    Some(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Backup {
        let mut backup = Backup::new(1_766_300_000);
        backup.bookmarks = Some(vec![zephium_core::backup::Mark {
            title: "Rust".into(),
            url: Some("https://www.rust-lang.org/".into()),
            children: Vec::new(),
        }]);
        backup.history = Some(vec![zephium_core::backup::Visit {
            url: "https://docs.rs/".into(),
            title: "Docs".into(),
            at: 1_766_200_000,
        }]);
        backup.settings = Some(BTreeMap::from([
            ("appearance".into(), "dark".into()),
            ("onboarding".into(), "done".into()),
        ]));
        backup.extensions = Some(vec![
            zephium_core::backup::Extension {
                id: "cjpalhdlnbpafiamejdnhcphjbkeiagm".into(),
                name: "uBlock Origin".into(),
                enabled: true,
                store: true,
            },
            zephium_core::backup::Extension {
                id: "zzzz".into(),
                name: "From a folder".into(),
                enabled: false,
                store: true,
            },
        ]);
        backup
    }

    fn ready(opened: Option<Opened>) -> Backup {
        match opened {
            Some(Opened::Ready(backup)) => *backup,
            Some(Opened::Locked(_)) => panic!("expected an open backup, found a locked one"),
            None => panic!("expected an open backup, found none"),
        }
    }

    fn locked(opened: Option<Opened>) -> Locked {
        match opened {
            Some(Opened::Locked(locked)) => locked,
            _ => panic!("expected a locked backup"),
        }
    }

    #[test]
    fn a_plain_backup_opens_without_a_password() {
        let bytes = file_bytes(&sample(), None, MIN_ITERATIONS).unwrap();
        assert_eq!(ready(read_file(&bytes)), sample());
    }

    #[test]
    fn a_locked_backup_opens_only_with_its_password_and_hides_its_contents() {
        let bytes = file_bytes(&sample(), Some("correct horse"), MIN_ITERATIONS).unwrap();
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains("rust-lang"));
        assert!(!text.contains("docs.rs"));
        assert!(!text.contains("uBlock"));
        let locked = locked(read_file(&bytes));
        assert_eq!(locked.iterations, MIN_ITERATIONS);
        assert_eq!(unlock(&locked, "wrong horse"), None);
        assert_eq!(unlock(&locked, ""), None);
        let plain_bytes = unlock(&locked, "correct horse").unwrap();
        assert_eq!(plain(&plain_bytes), Some(sample()));
        // Two files from the same backup and password share nothing sealed.
        let again = locked_again(&sample(), "correct horse");
        assert_ne!(again.salt, locked.salt);
        assert_ne!(again.nonce, locked.nonce);
        assert_ne!(again.data, locked.data);
    }

    fn locked_again(backup: &Backup, password: &str) -> Locked {
        locked(read_file(
            &file_bytes(backup, Some(password), MIN_ITERATIONS).unwrap(),
        ))
    }

    #[test]
    fn a_changed_or_odd_locked_file_is_refused() {
        let original = locked_again(&sample(), "pw");
        let mut changed = original.clone();
        let mut data = base64::engine::general_purpose::STANDARD
            .decode(&changed.data)
            .unwrap();
        data[0] ^= 1;
        changed.data = base64::engine::general_purpose::STANDARD.encode(&data);
        assert_eq!(unlock(&changed, "pw"), None);
        for iterations in [0, MIN_ITERATIONS - 1, MAX_ITERATIONS + 1] {
            let odd = Locked {
                iterations,
                ..original.clone()
            };
            assert_eq!(unlock(&odd, "pw"), None);
        }
        let short_salt = Locked {
            salt: base64::engine::general_purpose::STANDARD.encode([0u8; 8]),
            ..original.clone()
        };
        assert_eq!(unlock(&short_salt, "pw"), None);
        let bad_nonce = Locked {
            nonce: "not base64!".into(),
            ..original.clone()
        };
        assert_eq!(unlock(&bad_nonce, "pw"), None);
        assert!(unlock(&original, "pw").is_some());
    }

    #[test]
    fn files_that_are_not_backups_this_build_reads_are_refused() {
        assert!(read_file(b"").is_none());
        assert!(read_file(b"not json").is_none());
        assert!(read_file(b"{}").is_none());
        assert!(read_file(br#"{"format":"other","version":1,"created_at":1}"#).is_none());
        assert!(read_file(br#"{"format":"zephium-backup","version":2,"created_at":1}"#).is_none());
        assert!(read_file(br#"{"format":"zephium-backup","version":0,"created_at":1}"#).is_none());
        // A plain file must hold a backup; a bare envelope does not.
        assert!(read_file(br#"{"format":"zephium-backup","version":1}"#).is_none());
        let mut crowded = sample();
        crowded.extensions = Some(vec![
            zephium_core::backup::Extension {
                id: "a".repeat(32),
                name: String::new(),
                enabled: true,
                store: true,
            };
            zephium_core::backup::MAX_EXTENSIONS + 1
        ]);
        assert!(read_file(&serde_json::to_vec(&crowded).unwrap()).is_none());
        assert!(ready(read_file(br#"{"format":"zephium-backup","version":1,"created_at":1}"#))
            .bookmarks
            .is_none());
    }

    #[test]
    fn the_contents_count_what_a_restore_would_bring_back() {
        let view = serde_json::to_value(contents(&sample())).unwrap();
        assert_eq!(view["created_at"], "1766300000");
        assert_eq!(view["bookmarks"], 1);
        assert_eq!(view["history"], 1);
        // Onboarding stays with the install, so only one setting counts.
        assert_eq!(view["settings"], 1);
        let extensions = view["extensions"].as_array().unwrap();
        assert_eq!(extensions.len(), 2);
        assert_eq!(extensions[0]["chrome_store"], true);
        assert_eq!(extensions[0]["enabled"], true);
        // An id the Chrome Web Store could not list is found there by name.
        assert_eq!(extensions[1]["chrome_store"], false);
        let empty = serde_json::to_value(contents(&Backup::new(5))).unwrap();
        assert!(empty["bookmarks"].is_null());
        assert!(empty["history"].is_null());
        assert!(empty["settings"].is_null());
        assert!(empty["extensions"].is_null());
    }

    #[test]
    fn store_ids_are_32_letters_from_a_to_p() {
        assert!(store_id("cjpalhdlnbpafiamejdnhcphjbkeiagm"));
        assert!(!store_id("cjpalhdlnbpafiamejdnhcphjbkeiag"));
        assert!(!store_id("zjpalhdlnbpafiamejdnhcphjbkeiagm"));
        assert!(!store_id("CJPALHDLNBPAFIAMEJDNHCPHJBKEIAGM"));
    }

    #[test]
    fn passwords_are_bounded() {
        assert!(password_allowed("a"));
        assert!(!password_allowed(""));
        assert!(password_allowed(&"a".repeat(MAX_PASSWORD_BYTES)));
        assert!(!password_allowed(&"a".repeat(MAX_PASSWORD_BYTES + 1)));
    }
}
