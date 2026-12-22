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

  // Tab capture defaults to the active tab of the current window, which here
  // is the popup's own. Name the page the popup was opened over instead.
  const capture = chrome.tabCapture;
  if (pageless || !capture?.getMediaStreamId) return;
  const streamId = capture.getMediaStreamId;
  capture.getMediaStreamId = function (...args) {
    const callback = args.find(value => typeof value === 'function');
    const options = {...(args[0] && typeof args[0] === 'object' ? args[0] : {})};
    options.targetTabId ??= binding.tabId;
    return Reflect.apply(streamId, this, callback ? [options, callback] : [options]);
  };
  if (!capture.capture) return;
  const native = capture.capture;
  capture.capture = function (options, callback) {
    if (!options?.audio && !options?.video) return Reflect.apply(native, this, [options, callback]);
    const promise = (async () => {
      const id = await Reflect.apply(streamId, capture, [{targetTabId: binding.tabId}]);
      const source = constraints => ({...constraints, mandatory: {...constraints?.mandatory,
        chromeMediaSource: 'tab', chromeMediaSourceId: id}});
      return navigator.mediaDevices.getUserMedia({
        audio: options.audio ? source(options.audioConstraints) : false,
        video: options.video ? source(options.videoConstraints) : false
      });
    })();
    if (typeof callback !== 'function') return promise;
    promise.then(callback, error => {
      // Match the callback API's synchronous lastError lifetime.
      const runtime = chrome.runtime;
      const descriptor = Object.getOwnPropertyDescriptor(runtime, 'lastError');
      try {
        Object.defineProperty(runtime, 'lastError', {configurable: true, value: {message: error?.message || String(error)}});
        callback(null);
      } finally {
        if (descriptor) Object.defineProperty(runtime, 'lastError', descriptor);
        else delete runtime.lastError;
      }
    });
  };
})();
