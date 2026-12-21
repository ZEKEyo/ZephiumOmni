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
