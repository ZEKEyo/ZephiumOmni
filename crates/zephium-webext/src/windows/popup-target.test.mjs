import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./popup-target.js', import.meta.url), 'utf8');
// The script's objects come from another realm; compare their values.
const plain = value => JSON.parse(JSON.stringify(value));

function popup(binding, host = 'fixture') {
  const calls = [];
  const chrome = {tabs: {query(query, ...rest) { calls.push([query, ...rest]); return Promise.resolve(['native']); }}};
  vm.runInNewContext(source.replace('__ZEPHIUM_BINDING__', JSON.stringify(binding)), {
    chrome, queueMicrotask, Promise, Reflect,
    location: {protocol: 'chrome-extension:', host}
  });
  return {chrome, calls};
}

test('a popup over a page asks for that page when it asks for the active tab', async () => {
  const {chrome, calls} = popup({extensionId: 'fixture', tabId: 7, windowId: 3});
  assert.deepEqual(plain(await chrome.tabs.query({active: true, currentWindow: true})), ['native']);
  assert.deepEqual(plain(calls[0][0]), {active: true, windowId: 3});
  await chrome.tabs.query({active: true, windowId: 9});
  assert.deepEqual(plain(calls[1][0]), {active: true, windowId: 9});
});

test('a popup over no page finds no active tab, in promise and callback form', async () => {
  const {chrome, calls} = popup({extensionId: 'fixture', pageless: true});
  assert.deepEqual(plain(await chrome.tabs.query({active: true, currentWindow: true})), []);
  const answered = await new Promise(resolve => {
    assert.equal(chrome.tabs.query({active: true, lastFocusedWindow: true}, resolve), undefined);
  });
  assert.deepEqual(plain(answered), []);
  assert.equal(calls.length, 0);
  // Other questions still reach the browser.
  assert.deepEqual(plain(await chrome.tabs.query({})), ['native']);
  await chrome.tabs.query({active: true, windowId: 9});
  assert.deepEqual(plain(calls.map(([query]) => query)), [{}, {active: true, windowId: 9}]);
});

test('another extension or a malformed binding leaves tab queries alone', async () => {
  for (const [binding, host] of [
    [{extensionId: 'fixture', pageless: true}, 'other'],
    [{extensionId: 'fixture', tabId: 7, windowId: 3}, 'other'],
    [{extensionId: 'fixture', tabId: '7', windowId: 3}, 'fixture'],
    [{extensionId: 'fixture', pageless: 'yes'}, 'fixture']
  ]) {
    const {chrome, calls} = popup(binding, host);
    assert.deepEqual(plain(await chrome.tabs.query({active: true, currentWindow: true})), ['native']);
    assert.deepEqual(plain(calls[0][0]), {active: true, currentWindow: true});
  }
});

function capturing(binding, {refuse} = {}) {
  const asked = [], streams = [];
  const chrome = {runtime: {}, tabs: {query: async () => []}, tabCapture: {
    async getMediaStreamId(options) { asked.push(options); if (refuse) throw new Error(refuse); return 'stream-id'; },
    capture() { throw new Error('native capture would take the popup itself'); }
  }};
  const navigator = {mediaDevices: {getUserMedia: async constraints => { streams.push(constraints); return 'stream'; }}};
  vm.runInNewContext(source.replace('__ZEPHIUM_BINDING__', JSON.stringify(binding)), {
    chrome, navigator, queueMicrotask, Promise, Reflect, Object, Error, String,
    location: {protocol: 'chrome-extension:', host: 'fixture'}
  });
  return {chrome, asked, streams};
}

test('tab capture from a popup takes the page under it, in callback and promise form', async () => {
  const {chrome, asked, streams} = capturing({extensionId: 'fixture', tabId: 7, windowId: 3});
  assert.equal(await new Promise(resolve => chrome.tabCapture.capture({audio: true, video: false}, resolve)), 'stream');
  assert.equal(await chrome.tabCapture.capture({audio: true, audioConstraints: {mandatory: {echoCancellation: false}}}), 'stream');
  assert.deepEqual(plain(asked), [{targetTabId: 7}, {targetTabId: 7}]);
  assert.deepEqual(plain(streams[0]), {audio: {mandatory: {chromeMediaSource: 'tab', chromeMediaSourceId: 'stream-id'}}, video: false});
  assert.equal(streams[1].audio.mandatory.echoCancellation, false);
  await chrome.tabCapture.getMediaStreamId();
  await chrome.tabCapture.getMediaStreamId({targetTabId: 9});
  assert.deepEqual(plain(asked.slice(2)), [{targetTabId: 7}, {targetTabId: 9}]);
});

test('a refused capture answers with null and lastError for that callback only', async () => {
  const {chrome} = capturing({extensionId: 'fixture', tabId: 7, windowId: 3}, {refuse: 'Not invoked'});
  const seen = await new Promise(resolve => chrome.tabCapture.capture({audio: true},
    stream => resolve([stream, chrome.runtime.lastError?.message])));
  assert.deepEqual(plain(seen), [null, 'Not invoked']);
  assert.equal(chrome.runtime.lastError, undefined);
});
