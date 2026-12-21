(() => {
  const binding = __ZEPHIUM_BINDING__;
  if (location.protocol !== 'chrome-extension:' || location.host !== binding.extensionId) return;
  // Opened over a tab with no page (the new tab page, the browser's own
  // pages): no web page is active, so the popup's own window must not be
  // mistaken for one.
  const pageless = binding.pageless === true;
  if (!pageless && (!Number.isInteger(binding.tabId) || !Number.isInteger(binding.windowId))) return;
  const original = chrome.tabs.query;
  chrome.tabs.query = function (query, ...rest) {
    if (query?.active === true && query.windowId === undefined) {
      if (pageless) {
        const callback = rest.find(value => typeof value === 'function');
        if (callback === undefined) return Promise.resolve([]);
        queueMicrotask(() => callback([]));
        return undefined;
      }
      query = {...query, windowId: binding.windowId};
      delete query.currentWindow;
      delete query.lastFocusedWindow;
    }
    return Reflect.apply(original, this, [query, ...rest]);
  };
})();
