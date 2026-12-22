//! Starting a profile's extensions without holding up the window.
//!
//! Adding a package makes Chromium validate it again, up to a second each,
//! although it keeps every extension it was given. A package's directory never
//! changes once published, so one recorded as installed from the wanted
//! directory only has to be switched on. The rest of its startup (its hidden
//! host page) happens one extension at a time, between the person's own work.
use super::*;
use std::collections::BTreeMap;
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// Chromium writes what it installed to disk up to ten seconds later. Until
/// then a crash would leave the previous package behind a newer record.
const SETTLED: Duration = Duration::from_secs(30);
/// A gap in which input and window messages go ahead of the next extension.
const BREATH: Duration = Duration::from_millis(10);
const RECORD: &str = "zephium-extensions.json";
const RECORD_LIMIT: u64 = 256 * 1024;

/// Which package directory each native extension of a profile came from.
#[derive(Default, Debug, PartialEq, Eq)]
pub(super) struct Record(BTreeMap<String, String>);

impl Record {
    fn read(profile: &Path) -> Self {
        let path = profile.join(RECORD);
        let bounded = std::fs::symlink_metadata(&path)
            .is_ok_and(|data| data.is_file() && data.len() <= RECORD_LIMIT);
        if !bounded {
            return Self::default();
        }
        Self(
            std::fs::read(path)
                .ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok())
                .unwrap_or_default(),
        )
    }

    /// Replaces the file whole. A record that cannot be written is removed:
    /// without one, extensions are added again.
    fn write(&self, profile: &Path) {
        let path = profile.join(RECORD);
        let next = profile.join(format!("{RECORD}.next"));
        let written = serde_json::to_vec(&self.0)
            .map_err(std::io::Error::from)
            .and_then(|bytes| std::fs::write(&next, bytes))
            .and_then(|()| std::fs::rename(&next, &path));
        if let Err(error) = written {
            eprintln!("extensions: could not record installed packages: {error}");
            let _ = std::fs::remove_file(&path);
        }
    }

    fn holds(&self, id: &str, root: &Path) -> bool {
        self.0
            .get(id)
            .is_some_and(|recorded| Some(recorded.as_str()) == root.to_str())
    }

    fn set(&mut self, id: &str, root: Option<&Path>) -> bool {
        match root.and_then(Path::to_str) {
            Some(root) => self.0.insert(id.into(), root.into()).as_deref() != Some(root),
            None => self.0.remove(id).is_some(),
        }
    }
}

#[derive(Default)]
pub(super) struct Starting {
    records: HashMap<ProfileId, Record>,
    waiting: std::collections::VecDeque<Waiting>,
    draining: bool,
    settling: bool,
}

struct Waiting {
    profile: ProfileId,
    load: WebExtensionLoad,
    // Already switched on, ahead of its host page.
    early: Option<ICoreWebView2BrowserExtension>,
}

impl super::super::EngineHost {
    fn extension_record(&mut self, profile: ProfileId) -> Option<(PathBuf, &mut Record)> {
        let path = crate::erasure::prepare_profile_directory(&self.profiles_root, profile).ok()?;
        let record = self
            .windows_extensions
            .starting
            .records
            .entry(profile)
            .or_insert_with(|| Record::read(&path));
        Some((path, record))
    }

    /// The native extension already installed from exactly this package.
    fn installed_extension(
        &mut self,
        profile: ProfileId,
        native_profile: &ICoreWebView2Profile7,
        load: &WebExtensionLoad,
    ) -> Option<ICoreWebView2BrowserExtension> {
        let (_, record) = self.extension_record(profile)?;
        if !record.holds(&load.extension_id, &load.root) {
            return None;
        }
        native::list(native_profile)
            .ok()?
            .into_iter()
            .find(|item| native::extension_id(item).is_ok_and(|id| id == load.extension_id))
    }

    /// Switches on the recorded package, or adds it. True when it was added,
    /// which is recorded only once Chromium has surely stored it.
    pub(super) fn install_extension(
        &mut self,
        profile: ProfileId,
        native_profile: &ICoreWebView2Profile7,
        load: &WebExtensionLoad,
    ) -> Result<(ICoreWebView2BrowserExtension, bool), String> {
        if let Some(item) = self.installed_extension(profile, native_profile, load) {
            if native::enable(&item, true).is_ok() {
                return Ok((item, false));
            }
        }
        self.record_extension(profile, &load.extension_id, None);
        native::add(native_profile, &load.root)
            .map(|item| (item, true))
            .map_err(|error| format!("AddBrowserExtension: {error}"))
    }

    pub(super) fn record_extension(&mut self, profile: ProfileId, id: &str, root: Option<&Path>) {
        if let Some((path, record)) = self.extension_record(profile) {
            if record.set(id, root) {
                record.write(&path);
            }
        }
    }

    pub(super) fn settle_extension_records(&mut self) {
        if self.windows_extensions.starting.settling {
            return;
        }
        let dispatch = self.main_dispatch.clone();
        self.windows_extensions.starting.settling = std::thread::Builder::new()
            .name("extension-record".into())
            .spawn(move || {
                std::thread::sleep(SETTLED);
                dispatch(Box::new(|| {
                    super::super::dispatch::best_effort_with(|host| {
                        host.record_settled_extensions()
                    })
                }));
            })
            .is_ok();
    }

    fn record_settled_extensions(&mut self) {
        self.windows_extensions.starting.settling = false;
        let mut settled = Vec::new();
        let mut remaining = false;
        for ((profile, _), install) in &mut self.windows_extensions.installs {
            match &install.added {
                Some((at, _)) if at.elapsed() < SETTLED => remaining = true,
                Some(_) => settled.extend(
                    install
                        .added
                        .take()
                        .map(|(_, root)| (*profile, install.id.clone(), root)),
                ),
                None => {}
            }
        }
        for (profile, id, root) in settled {
            self.record_extension(profile, &id, Some(&root));
        }
        if remaining {
            self.settle_extension_records();
        }
    }

    pub(crate) fn load_web_extension(&mut self, profile: ProfileId, load: WebExtensionLoad) {
        self.cancel_waiting_extension(profile, load.install);
        // A replacement answers the person's own action. The first one of a
        // profile gives the others the native profile to be switched on in.
        let native_profile = (!self
            .windows_extensions
            .installs
            .contains_key(&(profile, load.install)))
        .then(|| self.live_extension_profile(profile))
        .flatten();
        let Some(native_profile) = native_profile else {
            self.load_and_settle(profile, load);
            return;
        };
        // On now, so the first page already has it; pages opened at startup
        // come after this in the queue.
        let early = self
            .installed_extension(profile, &native_profile, &load)
            .filter(|item| native::enable(item, true).is_ok());
        if early.is_some() {
            if let Ok(mut grants) = self.windows_extensions.navigation_grants(profile).lock() {
                grants.insert(load.extension_id.clone());
            }
        }
        self.windows_extensions.starting.waiting.push_back(Waiting {
            profile,
            load,
            early,
        });
        self.drain_waiting_extensions();
    }

    fn live_extension_profile(&self, profile: ProfileId) -> Option<ICoreWebView2Profile7> {
        self.windows_extensions
            .installs
            .iter()
            .filter(|((owner, _), install)| *owner == profile && install.bridge.alive.get())
            .find_map(|(_, install)| native::profile(&install.bridge.view.webview()).ok())
    }

    fn load_and_settle(&mut self, profile: ProfileId, load: WebExtensionLoad) -> bool {
        let install = load.install;
        let result = self.load_windows_extension(profile, load);
        let running = result.is_ok();
        self.sink.emit(EngineEvent::WebExtensionSettled {
            profile,
            install,
            result,
        });
        self.sink
            .emit(EngineEvent::ExtensionActionsInvalidated { profile });
        running
    }

    fn drain_waiting_extensions(&mut self) {
        if self.windows_extensions.starting.draining {
            return;
        }
        let dispatch = self.main_dispatch.clone();
        // Each step is asked for from outside this thread: a task it queued
        // itself would run before the window's own messages.
        let spawned = std::thread::Builder::new()
            .name("extension-startup".into())
            .spawn(move || {
                let mut dropped = 0;
                // A step a full queue drops is asked for again. One dropped
                // this often has no host left to run it.
                while dropped < 500 {
                    std::thread::sleep(BREATH);
                    let (sender, receiver) = mpsc::channel();
                    let accepted = dispatch(Box::new(move || {
                        super::super::dispatch::best_effort_with(move |host| {
                            let _ = sender.send(host.start_waiting_extension());
                        });
                    }));
                    match receiver.recv() {
                        _ if !accepted => return,
                        Ok(true) => dropped = 0,
                        Ok(false) => return,
                        Err(_) => dropped += 1,
                    }
                }
            });
        match spawned {
            Ok(_) => self.windows_extensions.starting.draining = true,
            Err(error) => {
                eprintln!("extensions: starting them all at once: {error}");
                while self.start_waiting_extension() {}
            }
        }
    }

    /// Starts the next extension. False once none is left.
    fn start_waiting_extension(&mut self) -> bool {
        if let Some(waiting) = self.windows_extensions.starting.waiting.pop_front() {
            let id = waiting.load.extension_id.clone();
            if !self.load_and_settle(waiting.profile, waiting.load) {
                if let Some(item) = waiting.early {
                    self.retire_early_extension(waiting.profile, &id, &item);
                }
            }
        }
        let more = !self.windows_extensions.starting.waiting.is_empty();
        self.windows_extensions.starting.draining = more;
        more
    }

    /// Drops an extension that has not started yet, switching it off again.
    pub(super) fn cancel_waiting_extension(
        &mut self,
        profile: ProfileId,
        install: ExtensionInstallId,
    ) {
        let waiting = &mut self.windows_extensions.starting.waiting;
        let Some(index) = waiting
            .iter()
            .position(|entry| entry.profile == profile && entry.load.install == install)
        else {
            return;
        };
        if let Some(Waiting {
            load,
            early: Some(item),
            ..
        }) = waiting.remove(index)
        {
            self.retire_early_extension(profile, &load.extension_id, &item);
        }
    }

    fn retire_early_extension(
        &mut self,
        profile: ProfileId,
        id: &str,
        item: &ICoreWebView2BrowserExtension,
    ) {
        self.windows_extensions.revoke_navigation(profile, id);
        // The item belongs to the controller it was listed through, which may
        // be gone; any other of the profile's reaches the same extension.
        let retired = native::enable(item, false).is_ok()
            || self
                .live_extension_profile(profile)
                .and_then(|native_profile| native::list(&native_profile).ok())
                .into_iter()
                .flatten()
                .find(|item| native::extension_id(item).is_ok_and(|found| found == id))
                .is_some_and(|item| native::enable(&item, false).is_ok());
        if !retired {
            eprintln!("extensions: an extension that did not start could not be disabled");
            self.quarantine_unverifiable_windows_profile(profile);
        }
    }

    /// Forgets a retiring profile's extensions that have not started. True
    /// when one that was switched on could not be switched off.
    pub(super) fn forget_waiting_extensions(&mut self, profile: ProfileId) -> bool {
        let starting = &mut self.windows_extensions.starting;
        starting.records.remove(&profile);
        let (gone, kept) = std::mem::take(&mut starting.waiting)
            .into_iter()
            .partition(|entry| entry.profile == profile);
        starting.waiting = kept;
        let gone: std::collections::VecDeque<Waiting> = gone;
        gone.iter()
            .filter_map(|entry| entry.early.as_ref())
            .fold(false, |failed, item| {
                native::enable(item, false).is_err() || failed
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_record_matches_only_the_exact_package_and_survives_a_restart() {
        let temp = tempfile::tempdir().unwrap();
        let (first, second) = (Path::new("C:\\p\\one"), Path::new("C:\\p\\two"));
        let mut record = Record::read(temp.path());
        assert!(!record.holds("a", first));
        assert!(record.set("a", Some(first)));
        assert!(!record.set("a", Some(first)));
        record.write(temp.path());

        let mut record = Record::read(temp.path());
        assert!(record.holds("a", first));
        assert!(!record.holds("a", second));
        assert!(!record.holds("b", first));
        assert!(record.set("a", None));
        assert!(!record.set("a", None));
        record.write(temp.path());
        assert_eq!(Record::read(temp.path()), Record::default());
    }

    #[test]
    fn an_unreadable_record_means_adding_extensions_again() {
        let temp = tempfile::tempdir().unwrap();
        for content in ["", "[1]", "{\"a\":1}"] {
            std::fs::write(temp.path().join(RECORD), content).unwrap();
            assert_eq!(Record::read(temp.path()), Record::default());
        }
        let large = format!("{{\"a\":\"{}\"}}", "x".repeat(RECORD_LIMIT as usize));
        std::fs::write(temp.path().join(RECORD), large).unwrap();
        assert_eq!(Record::read(temp.path()), Record::default());
    }
}
