// Runs in the page just before the host's own right click, which Chromium
// needs to record an extension as invoked. The page must not see that click:
// it could cancel it, lose focus or a selection, or open a menu of its own.
(() => {
  const types = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick', 'contextmenu'];
  let cover = null;
  // A listener the page put on the window earlier runs before ours. Until the
  // click is over, it cannot cancel this one menu.
  const prevent = Event.prototype.preventDefault;
  const returnValue = Object.getOwnPropertyDescriptor(Event.prototype, 'returnValue');
  const handler = window.oncontextmenu;
  const exempt = event => event.isTrusted && event.type === 'contextmenu';
  const clear = () => {
    clearTimeout(timer);
    for (const type of types) window.removeEventListener(type, stop, true);
    cover?.remove();
    Event.prototype.preventDefault = prevent;
    Object.defineProperty(Event.prototype, 'returnValue', returnValue);
    window.oncontextmenu = handler;
  };
  const stop = event => {
    if (!event.isTrusted) return;
    event.stopImmediatePropagation();
    // Keeps focus and selection. The context menu itself must stay allowed.
    if (event.type === 'mousedown') event.preventDefault();
    if (event.type === 'contextmenu') clear();
  };
  // Outlasts the host's own wait for the menu.
  const timer = setTimeout(clear, 2000);
  for (const type of types) window.addEventListener(type, stop, true);
  window.oncontextmenu = null;
  Event.prototype.preventDefault = function () { if (!exempt(this)) Reflect.apply(prevent, this, []); };
  Object.defineProperty(Event.prototype, 'returnValue', {...returnValue,
    set(value) { if (value || !exempt(this)) Reflect.apply(returnValue.set, this, [value]); }});
  try {
    // Over whatever sits in the corner: a frame there would take the click.
    cover = document.createElement('div');
    cover.style.cssText = 'all:initial;position:fixed;inset:0 auto auto 0;width:4px;height:4px;margin:0;border:0;padding:0;opacity:0;z-index:2147483647';
    cover.popover = 'manual';
    document.documentElement.append(cover);
    cover.showPopover?.();
  } catch { /* Not an HTML document; the listeners still apply. */ }
  return true;
})()
