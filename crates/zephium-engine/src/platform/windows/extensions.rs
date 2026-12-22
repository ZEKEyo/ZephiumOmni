//! Small, apartment-bound WebView2 extension operations. No extension API emulation.
use std::cell::{Cell, RefCell};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    take_pwstr, BrowserExtensionEnableCompletedHandler, BrowserExtensionRemoveCompletedHandler,
    CallDevToolsProtocolMethodCompletedHandler, ProfileAddBrowserExtensionCompletedHandler,
    ProfileGetBrowserExtensionsCompletedHandler,
};
use windows::core::{Interface, HSTRING, PWSTR};
use windows::Win32::Foundation::{E_FAIL, POINT};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, MsgWaitForMultipleObjectsEx, PeekMessageW, PostQuitMessage, TranslateMessage,
    MSG, MWMO_INPUTAVAILABLE, PM_REMOVE, QS_ALLINPUT, WM_QUIT,
};

pub(crate) type Result<T> = std::result::Result<T, String>;

const TIMED_OUT: &str = "Native extension operation timed out.";

// A DevTools call that timed out means the browser process is not answering
// (an extension's prompt, for one). Every further call would hold this UI
// thread for the whole deadline again, so they are refused for a while.
const CDP_PAUSE: Duration = Duration::from_secs(30);

// How long a busy page may take to answer the host's right click. A person
// waits this long for the extension at worst; without it they get one that
// cannot reach the page.
const MENU_BUDGET: Duration = Duration::from_millis(1500);
// A click nobody waits for any more can still open its menu this much later.
const LATE_MENU: Duration = Duration::from_secs(10);

thread_local! {
    static CDP_PAUSED_UNTIL: Cell<Option<Instant>> = const { Cell::new(None) };
    // The one host-made right click whose menu is about to be asked for.
    static INVOCATION: RefCell<Option<Invocation>> = const { RefCell::new(None) };
    static INVOCATIONS: Cell<u64> = const { Cell::new(0) };
    // Until when a host-made right click that went unanswered may still ask
    // for its menu.
    static LATE_UNTIL: Cell<Option<Instant>> = const { Cell::new(None) };
}

struct Invocation {
    token: String,
    chosen: mpsc::Sender<windows::core::Result<bool>>,
}

// WebView2 completion callbacks run on this STA. The engine's dispatch owner
// defers reentrant host work; the deadline never authorizes a late operation.
fn wait<T>(rx: mpsc::Receiver<windows::core::Result<T>>) -> Result<T> {
    wait_within(rx, Duration::from_secs(5))
}

fn wait_within<T>(rx: mpsc::Receiver<windows::core::Result<T>>, budget: Duration) -> Result<T> {
    wait_using(rx, budget, |remaining| {
        // SAFETY: waits on this thread's own queue with no handles.
        unsafe {
            MsgWaitForMultipleObjectsEx(
                None,
                remaining.as_millis().min(u128::from(u32::MAX)) as u32,
                QS_ALLINPUT,
                MWMO_INPUTAVAILABLE,
            );
        }
    })
}

/// Pumps this thread's messages until `rx` answers, sleeping in `wait`
/// between batches; the pump itself may deliver the answer.
fn wait_using<T>(
    rx: mpsc::Receiver<windows::core::Result<T>>,
    budget: Duration,
    mut wait: impl FnMut(Duration),
) -> Result<T> {
    let deadline = Instant::now() + budget;
    let settled = |rx: &mpsc::Receiver<windows::core::Result<T>>| match rx.try_recv() {
        Ok(result) => Some(result.map_err(|e| e.to_string())),
        Err(mpsc::TryRecvError::Disconnected) => {
            Some(Err("Native extension callback was lost.".into()))
        }
        Err(mpsc::TryRecvError::Empty) => None,
    };
    loop {
        if let Some(result) = settled(&rx) {
            return result;
        }
        if Instant::now() >= deadline {
            return Err(TIMED_OUT.into());
        }
        // SAFETY: local message storage and the controller's owning UI thread.
        unsafe {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_QUIT {
                    PostQuitMessage(message.wParam.0 as i32);
                    // A completion the pump already ran stands; shutdown
                    // does not undo an operation that finished.
                    return settled(&rx)
                        .unwrap_or_else(|| Err("The browser is shutting down.".into()));
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
                if Instant::now() >= deadline {
                    break;
                }
            }
        }
        // The pump may just have run the completion, and an empty queue would
        // not wake the wait below until the deadline.
        if let Some(result) = settled(&rx) {
            return result;
        }
        // The completion arrives as a message to this thread: sleep until
        // one does instead of checking a thousand times a second.
        wait(deadline.saturating_duration_since(Instant::now()));
    }
}

pub(crate) fn profile(core: &ICoreWebView2) -> windows::core::Result<ICoreWebView2Profile7> {
    // SAFETY: all COM objects are confined to their owning apartment.
    unsafe { core.cast::<ICoreWebView2_13>()?.Profile()?.cast() }
}

pub(crate) fn extension_id(item: &ICoreWebView2BrowserExtension) -> windows::core::Result<String> {
    let mut id = PWSTR::null();
    // SAFETY: valid output storage; take_pwstr releases COM's allocation.
    unsafe {
        item.Id(&mut id)?;
    }
    Ok(take_pwstr(id))
}

pub(crate) fn list(profile: &ICoreWebView2Profile7) -> Result<Vec<ICoreWebView2BrowserExtension>> {
    let (tx, rx) = mpsc::channel();
    let handler =
        ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |status, list| {
            let result = (|| {
                status?;
                let list = list.ok_or_else(|| windows::core::Error::from(E_FAIL))?;
                let mut count = 0;
                // SAFETY: list owns its entries; bound the native inventory before allocation.
                unsafe {
                    list.Count(&mut count)?;
                    if count > 64 {
                        return Err(E_FAIL.into());
                    }
                    (0..count)
                        .map(|index| list.GetValueAtIndex(index))
                        .collect()
                }
            })();
            let _ = tx.send(result);
            Ok(())
        }));
    // SAFETY: WebView2 retains the completion handler.
    unsafe { profile.GetBrowserExtensions(&handler) }.map_err(|e| e.to_string())?;
    wait(rx)
}

pub(crate) fn enable(item: &ICoreWebView2BrowserExtension, enabled: bool) -> Result<()> {
    let (tx, rx) = mpsc::channel();
    let late_item = item.clone();
    let handler = BrowserExtensionEnableCompletedHandler::create(Box::new(move |status| {
        if tx.send(status).is_err() && enabled {
            let handler = BrowserExtensionEnableCompletedHandler::create(Box::new(|_| Ok(())));
            // SAFETY: a timed-out enable has no live owner; revoke it on this STA.
            let _ = unsafe { late_item.Enable(false, &handler) };
        }
        Ok(())
    }));
    // SAFETY: retained native extension on its apartment.
    unsafe { item.Enable(enabled, &handler) }.map_err(|e| e.to_string())?;
    wait(rx)
}

pub(crate) fn remove(item: &ICoreWebView2BrowserExtension) -> Result<()> {
    let (tx, rx) = mpsc::channel();
    let handler = BrowserExtensionRemoveCompletedHandler::create(Box::new(move |status| {
        let _ = tx.send(status);
        Ok(())
    }));
    // SAFETY: retained native extension on its apartment.
    unsafe { item.Remove(&handler) }.map_err(|e| e.to_string())?;
    wait(rx)
}

pub(crate) fn add(
    profile: &ICoreWebView2Profile7,
    root: &std::path::Path,
) -> Result<ICoreWebView2BrowserExtension> {
    let (tx, rx) = mpsc::channel();
    let handler =
        ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |status, item| {
            let result =
                status.and_then(|()| item.ok_or_else(|| windows::core::Error::from(E_FAIL)));
            if let Err(mpsc::SendError(Ok(item))) = tx.send(result) {
                // A late successful install must not execute after the owner gave up.
                let handler = BrowserExtensionEnableCompletedHandler::create(Box::new(|_| Ok(())));
                // SAFETY: late callback still runs on the owning apartment.
                let _ = unsafe { item.Enable(false, &handler) };
            }
            Ok(())
        }));
    // SAFETY: the immutable package remains on disk while installed.
    unsafe {
        profile.AddBrowserExtension(&HSTRING::from(root.to_string_lossy().as_ref()), &handler)
    }
    .map_err(|e| e.to_string())?;
    wait(rx)
}

pub(crate) fn cdp(core: &ICoreWebView2, method: &str, parameters: Value) -> Result<Value> {
    if CDP_PAUSED_UNTIL
        .get()
        .is_some_and(|until| Instant::now() < until)
    {
        return Err("The browser process is not answering.".into());
    }
    let (tx, rx) = mpsc::channel();
    let handler =
        CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, result| {
            let _ = tx.send(status.map(|()| result));
            Ok(())
        }));
    // SAFETY: host-selected fixed methods only; no page-provided CDP dispatcher.
    unsafe {
        core.CallDevToolsProtocolMethod(
            &HSTRING::from(method),
            &HSTRING::from(parameters.to_string()),
            &handler,
        )
    }
    .map_err(|e| e.to_string())?;
    let reply = wait_within(rx, Duration::from_secs(2)).inspect_err(|error| {
        if error == TIMED_OUT {
            CDP_PAUSED_UNTIL.set(Some(Instant::now() + CDP_PAUSE));
        }
    })?;
    CDP_PAUSED_UNTIL.set(None);
    serde_json::from_str(&reply).map_err(|e| e.to_string())
}

/// Sends a fixed DevTools method. The receiver may be dropped.
fn send_cdp(
    core: &ICoreWebView2,
    method: &str,
    parameters: &Value,
) -> Result<mpsc::Receiver<windows::core::Result<String>>> {
    let (tx, rx) = mpsc::channel();
    let handler =
        CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |status, result| {
            let _ = tx.send(status.map(|()| result));
            Ok(())
        }));
    // SAFETY: host-selected fixed methods only; no page-provided CDP dispatcher.
    unsafe {
        core.CallDevToolsProtocolMethod(
            &HSTRING::from(method),
            &HSTRING::from(parameters.to_string()),
            &handler,
        )
    }
    .map_err(|e| e.to_string())?;
    Ok(rx)
}

/// Whether a host-owned script answers true in time.
fn evaluates_true(core: &ICoreWebView2, expression: &str, budget: Duration) -> Result<bool> {
    let reply = wait_within(
        send_cdp(
            core,
            "Runtime.evaluate",
            &json!({"expression": expression, "awaitPromise": true, "returnByValue": true}),
        )?,
        budget,
    )?;
    let reply: Value = serde_json::from_str(&reply).map_err(|e| e.to_string())?;
    Ok(reply["result"]["value"] == true)
}

/// Tells Chromium the person invoked an extension on `page`, as its own
/// toolbar would. Chromium then lends the extension that tab (`activeTab`,
/// tab capture) until it navigates elsewhere; nothing is granted here.
///
/// WebView2 has no call for this. Choosing one of the extension's own menu
/// items is an invocation, so `bridge` (its host page) adds one, a right click
/// hidden from the page asks for the menu, and `choose_invocation` picks it
/// without showing anything. Every wait is bounded: a page that does not answer
/// only costs the extension this access, and its late menu is never shown. False when nothing was invoked.
pub(crate) fn invoke(bridge: &ICoreWebView2, page: &ICoreWebView2) -> Result<bool> {
    if CDP_PAUSED_UNTIL
        .get()
        .is_some_and(|until| Instant::now() < until)
    {
        return Err("The browser process is not answering.".into());
    }
    let sequence = INVOCATIONS.get().wrapping_add(1);
    INVOCATIONS.set(sequence);
    let token = format!("zephium-invoke-{sequence}");
    let offered = evaluates_true(
        bridge,
        &format!("window.__zephiumInvoke?.('{token}')"),
        Duration::from_secs(1),
    );
    if !matches!(offered, Ok(true)) {
        // The item may still appear once the host page answers: take it back.
        let _ = send_cdp(
            bridge,
            "Runtime.evaluate",
            &json!({"expression": format!("window.__zephiumInvoked?.('{token}', false)")}),
        );
        return offered;
    }
    let chosen = (|| {
        evaluates_true(
            page,
            zephium_webext::windows::INVOKE_SHIELD_SCRIPT,
            Duration::from_secs(1),
        )?;
        let (tx, rx) = mpsc::channel();
        INVOCATION.set(Some(Invocation {
            token: token.clone(),
            chosen: tx,
        }));
        for (kind, buttons) in [("mousePressed", 2), ("mouseReleased", 0)] {
            send_cdp(
                page,
                "Input.dispatchMouseEvent",
                &json!({"type": kind, "x": 1, "y": 1, "button": "right",
                    "buttons": buttons, "clickCount": 1}),
            )?;
        }
        wait_within(rx, MENU_BUDGET)
            .inspect_err(|_| LATE_UNTIL.set(Some(Instant::now() + LATE_MENU)))
    })();
    INVOCATION.set(None);
    // Waits for Chromium to run the item, then removes it either way.
    let selected = matches!(chosen, Ok(true));
    let ran = evaluates_true(
        bridge,
        &format!("window.__zephiumInvoked?.('{token}', {selected})"),
        Duration::from_millis(500),
    );
    chosen?;
    ran
}

/// Answers the menu a host-made right click asked for. True when it was that
/// one: the item is chosen, if it is there, and no menu may be shown.
pub(crate) fn choose_invocation(args: &ICoreWebView2ContextMenuRequestedEventArgs) -> bool {
    let late = LATE_UNTIL
        .get()
        .is_some_and(|until| Instant::now() < until);
    let Some(invocation) = INVOCATION.take() else {
        if late && at_host_click(args) {
            LATE_UNTIL.set(None);
            return true;
        }
        return false;
    };
    let chosen = (|| {
        // SAFETY: the live event's own arguments, on its owning UI thread.
        unsafe {
            let Some(command) = invocation_command(&args.MenuItems()?, &invocation.token, 2)?
            else {
                return Ok(false);
            };
            args.SetSelectedCommandId(command)?;
        }
        Ok(true)
    })();
    if late && matches!(chosen, Ok(false)) {
        // An earlier click's menu, made before this item existed. The one
        // being waited for is still to come.
        LATE_UNTIL.set(None);
        INVOCATION.set(Some(invocation));
        return true;
    }
    let _ = invocation.chosen.send(chosen);
    true
}

/// Whether a menu was asked for in the page's corner, where the host clicks.
fn at_host_click(args: &ICoreWebView2ContextMenuRequestedEventArgs) -> bool {
    let mut point = POINT::default();
    // SAFETY: the live event's own arguments, on its owning UI thread.
    unsafe { args.Location(&mut point) }.is_ok()
        && (0..=8).contains(&point.x)
        && (0..=8).contains(&point.y)
}

/// The command of the item labelled `token`. An extension with several items
/// has them in a submenu.
unsafe fn invocation_command(
    items: &ICoreWebView2ContextMenuItemCollection,
    token: &str,
    depth: u8,
) -> windows::core::Result<Option<i32>> {
    let mut count = 0;
    items.Count(&mut count)?;
    for index in 0..count.min(256) {
        let item = items.GetValueAtIndex(index)?;
        let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
        item.Kind(&mut kind)?;
        if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU {
            if depth > 0 {
                if let Some(command) = invocation_command(&item.Children()?, token, depth - 1)? {
                    return Ok(Some(command));
                }
            }
            continue;
        }
        let mut label = PWSTR::null();
        item.Label(&mut label)?;
        if take_pwstr(label) == token {
            let mut command = 0;
            item.CommandId(&mut command)?;
            return Ok(Some(command));
        }
    }
    Ok(None)
}

pub(crate) fn window_id(core: &ICoreWebView2) -> Result<i64> {
    cdp(core, "Browser.getWindowForTarget", json!({}))?["windowId"]
        .as_i64()
        .ok_or_else(|| "Native tab identity is unavailable.".into())
}

pub(crate) fn is_runtime_component(id: &str) -> bool {
    matches!(
        id,
        "dgiklkfkllikcanfonkcabmbdfmgleag" | "mhjfbmdgcfjbbpaeojofohoefgiehjai"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, PostMessageW, RegisterClassW, HWND_MESSAGE,
        WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP, WNDCLASSW,
    };

    thread_local! {
        static COMPLETION: Cell<Option<mpsc::Sender<windows::core::Result<u32>>>> =
            const { Cell::new(None) };
    }

    unsafe extern "system" fn deliver(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if message == WM_APP {
            if let Some(sender) = COMPLETION.take() {
                let _ = sender.send(Ok(7));
            }
            return LRESULT(0);
        }
        // SAFETY: forwards this window's own message unchanged.
        unsafe { DefWindowProcW(window, message, wparam, lparam) }
    }

    /// A message-only window whose `WM_APP` sends the completion, as
    /// WebView2 delivers one through this thread's queue.
    fn deliver_window() -> HWND {
        // SAFETY: a message-only window owned and destroyed by this thread.
        unsafe {
            let instance = GetModuleHandleW(None).unwrap();
            let class = WNDCLASSW {
                lpfnWndProc: Some(deliver),
                hInstance: instance.into(),
                lpszClassName: w!("ZephiumExtensionWaitTest"),
                ..Default::default()
            };
            RegisterClassW(&class);
            CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("ZephiumExtensionWaitTest"),
                None,
                WINDOW_STYLE::default(),
                0,
                0,
                0,
                0,
                Some(HWND_MESSAGE),
                None,
                Some(instance.into()),
                None,
            )
            .unwrap()
        }
    }

    #[test]
    fn a_completion_the_pump_delivers_answers_without_waiting() {
        let (sender, receiver) = mpsc::channel();
        COMPLETION.set(Some(sender));
        let window = deliver_window();
        // SAFETY: the window is live on this thread.
        unsafe { PostMessageW(Some(window), WM_APP, WPARAM(0), LPARAM(0)).unwrap() };

        let mut waits = 0;
        let answer = wait_using(receiver, Duration::from_secs(5), |_| waits += 1);
        // SAFETY: destroys the window this test created.
        unsafe { DestroyWindow(window).unwrap() };

        assert_eq!(answer, Ok(7));
        assert_eq!(waits, 0, "the loop slept after the answer had arrived");
    }

    #[test]
    fn a_completion_delivered_before_shutdown_still_answers() {
        let (sender, receiver) = mpsc::channel();
        COMPLETION.set(Some(sender));
        let window = deliver_window();
        // SAFETY: the window is live on this thread; the quit message is
        // taken back off the queue below.
        unsafe {
            PostMessageW(Some(window), WM_APP, WPARAM(0), LPARAM(0)).unwrap();
            PostQuitMessage(0);
        }

        let answer = wait_using(receiver, Duration::from_secs(5), |_| {});
        // SAFETY: drains the quit the loop posted again, then destroys the
        // window this test created.
        unsafe {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {}
            DestroyWindow(window).unwrap();
        }

        assert_eq!(answer, Ok(7));
    }
}
