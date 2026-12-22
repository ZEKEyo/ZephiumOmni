import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./popup-size.js', import.meta.url), 'utf8');
function fixture({frame = false, reduced = false, background = 'rgba(0, 0, 0, 0)', height = 80} = {}) {
  const messages = [], events = {}, frames = [];
  const state = {width: 320, height, rootWidth: 400, rootHeight: 600,
    animations: 0, disconnected: 0, observers: [], look: null, empty: null};
  const window = {};
  const view = {innerWidth: 400, innerHeight: 600};
  const document = {readyState: 'loading',
    documentElement: {get scrollWidth() { return Math.max(state.rootWidth, view.innerWidth); },
      get scrollHeight() { return Math.max(state.rootHeight, view.innerHeight); }, animate() { state.animations++; }},
    body: {get scrollWidth() { return state.width; }, get scrollHeight() { return state.height; },
      getBoundingClientRect: () => ({width: state.width, height: state.height})}};
  class Observer { constructor(callback) { state.observers.push(callback); }
    observe() {} disconnect() { state.disconnected++; } }
  const context = vm.createContext({window, top: frame ? {} : window, document,
    getComputedStyle: () => ({marginLeft: '0', marginRight: '0', marginTop: '0', marginBottom: '0',
      backgroundColor: background, backgroundImage: 'none'}),
    matchMedia: () => ({matches: reduced}),
    chrome: {webview: {postMessage: value => messages.push(JSON.parse(value))}},
    addEventListener: (name, handler) => { events[name] = handler; },
    requestAnimationFrame: handler => frames.push(handler),
    setInterval: handler => { state.look = handler; return 1; }, clearInterval: () => { state.look = null; },
    setTimeout: handler => { state.empty = handler; return 2; }, clearTimeout: () => { state.empty = null; },
    ResizeObserver: Observer, MutationObserver: Observer
  });
  Object.defineProperties(context, {innerWidth: {get: () => view.innerWidth}, innerHeight: {get: () => view.innerHeight}});
  vm.runInContext(source, context);
  const flush = () => { assert.equal(frames.length, 1); frames.shift()(); };
  const resize = () => { state.observers[0](); state.observers[0](); flush(); };
  // The native window follows each request.
  const fit = () => { const size = messages.at(-1);
    view.innerWidth = size.width; view.innerHeight = size.height; };
  return {state, window, messages, events, frames, flush, resize, fit};
}

test('first size waits for load but does not depend on a hidden-window animation frame', () => {
  const {messages, events} = fixture();
  assert.equal(messages.length, 0);
  events.load();
  assert.deepEqual(messages, [{kind: 'popup-size', width: 320, height: 80}]);
});

test('a page that renders after load is not shown as an empty strip', () => {
  const {messages, events, frames, state} = fixture({height: 0});
  events.load();
  assert.equal(messages.length, 0);
  state.height = 200;
  state.observers[1]();
  assert.equal(frames.length, 0);
  assert.deepEqual(messages, [{kind: 'popup-size', width: 320, height: 200}]);
});

test('a page that stays empty is still shown', () => {
  const {messages, events, state} = fixture({height: 0});
  events.load();
  state.empty();
  assert.deepEqual(messages, [{kind: 'popup-size', width: 320, height: 25}]);
});

test('content can grow and shrink; observer bursts coalesce and unchanged sizes do not repeat', () => {
  const {messages, events, state, resize} = fixture();
  events.load();
  resize();
  assert.equal(messages.length, 1);
  state.height = 500;
  resize();
  assert.equal(messages.at(-1).height, 500);
  state.height = 60;
  resize();
  assert.equal(messages.at(-1).height, 60);
  events.pagehide();
  assert.equal(state.disconnected, 2);
  assert.deepEqual([state.look, state.empty], [null, null]);
});

test('growth no observer reports is found by looking', () => {
  const {messages, events, state, flush} = fixture();
  events.load();
  state.height = 300;
  state.look();
  flush();
  assert.equal(messages.at(-1).height, 300);
});

test('content overflowing a fixed body keeps the popup grown until the body changes', () => {
  const {messages, events, state, resize, fit} = fixture();
  state.rootHeight = 0;
  events.load();
  fit();
  state.rootHeight = 450;
  resize();
  fit();
  assert.equal(messages.at(-1).height, 450);
  // The overflow now fits the viewport, which must not read as shrinking.
  resize();
  resize();
  assert.equal(messages.length, 2);
  state.rootHeight = 0;
  state.height = 90;
  resize();
  assert.equal(messages.at(-1).height, 90);
});

test('size is bounded and overflowing root content is included', () => {
  const {messages, events, state, resize} = fixture();
  state.width = 2000; state.height = 3000;
  events.load();
  assert.deepEqual(messages.at(-1), {kind: 'popup-size', width: 800, height: 600});
  state.width = 0; state.height = 0;
  resize();
  assert.deepEqual(messages.at(-1), {kind: 'popup-size', width: 25, height: 25});
  state.rootWidth = 650;
  resize();
  assert.equal(messages.at(-1).width, 650);
});

test('the fade respects reduced motion and pages with their own background; frames cannot request sizing', () => {
  for (const [options, animations] of [[{}, 1], [{reduced: true}, 0], [{background: 'rgb(20, 20, 20)'}, 0]]) {
    const {window, state} = fixture(options);
    window.__zephiumPopupShown();
    assert.equal(state.animations, animations);
  }
  const {window, events} = fixture({frame: true});
  assert.equal(window.__zephiumPopupShown, undefined);
  assert.deepEqual(events, {});
});
