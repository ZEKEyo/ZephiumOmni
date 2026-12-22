//! When a page may have its memory trimmed.
//!
//! The low memory target pages a page's memory out, and what it still needs
//! comes back one fault at a time. On a page at rest nobody notices; on one
//! being loaded or just switched to, that is the wait the person sees. Such a
//! page runs unhindered and is trimmed once it has settled.
use std::cell::Cell;
use std::time::{Duration, Instant};

use zephium_core::ids::ItemId;

/// A page is still building itself for a while after its load event.
const SETTLE: Duration = Duration::from_secs(8);
/// A load that never ends must not hold its memory forever.
const LONGEST_LOAD: Duration = Duration::from_secs(30);

pub(super) struct PageRest {
    from: Cell<Instant>,
    low: Cell<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Trim {
    Leave,
    /// Give the page the low target it does not have yet.
    Lower,
    /// Raise and drop the target, which trims what grew back.
    Renew,
}

impl PageRest {
    /// A view starts at the low target; its first load raises it.
    pub(super) fn new() -> Self {
        Self {
            from: Cell::new(Instant::now()),
            low: Cell::new(true),
        }
    }

    pub(super) fn loading(&self, now: Instant) {
        self.from.set(now + LONGEST_LOAD);
    }

    pub(super) fn loaded(&self, now: Instant) {
        self.from.set(now + SETTLE);
    }

    /// Shown again: it runs unhindered for a while.
    fn stirred(&self, now: Instant) {
        self.from.set(self.from.get().max(now + SETTLE));
    }

    /// Changed its address without a load, as sites that swap their own pages
    /// do. One that keeps doing so is still trimmed: only a page already low
    /// is given more time.
    fn swapped(&self, now: Instant) -> bool {
        let low = self.low.get();
        if low {
            self.stirred(now);
        }
        low
    }

    /// Whether the target was low and has to be raised.
    fn raise(&self) -> bool {
        self.low.replace(false)
    }

    /// What the periodic trim does. A page off screen is lowered once, not
    /// kept trimmed: its memory only grows while it runs.
    fn trim(&self, now: Instant, visible: bool) -> Trim {
        if now < self.from.get() {
            Trim::Leave
        } else if !self.low.replace(true) {
            Trim::Lower
        } else if visible {
            Trim::Renew
        } else {
            Trim::Leave
        }
    }
}

impl super::EngineHost {
    /// A page the person is waiting for gets its memory back at once.
    pub(super) fn wake_page_memory(&self, id: ItemId) {
        use wry::WebViewExtWindows;
        let Some(view) = self.views.get(&id) else {
            return;
        };
        view.page_rest.stirred(Instant::now());
        if view.page_rest.raise() {
            let _ = view
                .view
                .set_memory_usage_level(wry::MemoryUsageLevel::Normal);
        }
    }

    pub(super) fn wake_swapped_page_memory(&self, id: ItemId) {
        if self
            .views
            .get(&id)
            .is_some_and(|view| view.page_rest.swapped(Instant::now()))
        {
            self.wake_page_memory(id);
        }
    }

    /// Lowers pages that have settled and renews the low memory target of
    /// those on screen. WebView2 trims its processes when the target drops,
    /// and they grow back as the page runs. This pages idle memory out rather
    /// than freeing it; a page keeps playing throughout.
    pub(crate) fn trim_page_memory(&self) {
        use wry::WebViewExtWindows;
        let now = Instant::now();
        for (id, view) in &self.views {
            if self.dormant.contains(id) {
                continue;
            }
            let trim = view.page_rest.trim(now, !self.hidden.contains(id));
            if trim == Trim::Renew {
                let _ = view
                    .view
                    .set_memory_usage_level(wry::MemoryUsageLevel::Normal);
            }
            if trim != Trim::Leave {
                let _ = view
                    .view
                    .set_memory_usage_level(wry::MemoryUsageLevel::Low);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_is_trimmed_only_after_its_load_has_settled() {
        let rest = PageRest::new();
        let start = Instant::now();
        rest.loading(start);
        assert!(rest.raise());
        assert!(!rest.raise());
        assert_eq!(rest.trim(start + Duration::from_secs(20), true), Trim::Leave);
        let loaded = start + Duration::from_secs(21);
        rest.loaded(loaded);
        assert_eq!(rest.trim(loaded + Duration::from_secs(7), true), Trim::Leave);
        let settled = loaded + SETTLE;
        assert_eq!(rest.trim(settled, true), Trim::Lower);
        assert_eq!(rest.trim(settled, true), Trim::Renew);
    }

    #[test]
    fn a_load_that_never_ends_is_trimmed_anyway() {
        let rest = PageRest::new();
        let start = Instant::now();
        rest.loading(start);
        rest.raise();
        assert_eq!(rest.trim(start + LONGEST_LOAD, true), Trim::Lower);
    }

    #[test]
    fn a_hidden_page_is_lowered_once_and_left_alone_until_shown() {
        let rest = PageRest::new();
        let start = Instant::now();
        rest.loaded(start);
        rest.raise();
        let settled = start + SETTLE;
        assert_eq!(rest.trim(settled, false), Trim::Lower);
        assert_eq!(rest.trim(settled, false), Trim::Leave);
        rest.stirred(settled);
        assert!(rest.raise());
        assert_eq!(rest.trim(settled + Duration::from_secs(1), true), Trim::Leave);
    }

    #[test]
    fn a_page_that_keeps_swapping_its_address_is_still_trimmed() {
        let rest = PageRest::new();
        let start = Instant::now();
        assert!(rest.swapped(start));
        rest.raise();
        assert!(!rest.swapped(start + Duration::from_secs(7)));
        assert_eq!(rest.trim(start + SETTLE, true), Trim::Lower);
    }

    #[test]
    fn being_shown_does_not_cut_a_load_short() {
        let rest = PageRest::new();
        let start = Instant::now();
        rest.loading(start);
        rest.raise();
        rest.stirred(start);
        assert_eq!(rest.trim(start + SETTLE, true), Trim::Leave);
    }
}
