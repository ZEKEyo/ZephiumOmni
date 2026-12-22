import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./invoke-shield.js', import.meta.url), 'utf8');

function page() {
  class Event {
    constructor(type, isTrusted = true) { Object.assign(this, {type, isTrusted, prevented: false, stopped: false}); }
    preventDefault() { this.prevented = true; }
    get returnValue() { return !this.prevented; }
    set returnValue(value) { if (!value) this.prevented = true; }
    stopImmediatePropagation() { this.stopped = true; }
  }
  const listeners = new Map(), timers = new Set(), handler = () => false;
  const window = {oncontextmenu: handler,
    addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: type => listeners.delete(type)};
  const cover = {style: {}, attached: false, showPopover() {}, remove() { this.attached = false; }};
  const document = {createElement: () => cover, documentElement: {append: node => { node.attached = true; }}};
  const native = Object.getOwnPropertyDescriptors(Event.prototype);
  const run = () => vm.runInNewContext(source, {window, document, Event, Object, Reflect,
    setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn)});
  const restored = () => listeners.size === 0 && !cover.attached && window.oncontextmenu === handler &&
    Event.prototype.preventDefault === native.preventDefault.value &&
    Object.getOwnPropertyDescriptor(Event.prototype, 'returnValue').set === native.returnValue.set;
  return {Event, listeners, timers, cover, run, restored};
}

test('the page can neither see nor cancel the host click, and everything is put back', () => {
  const {Event, listeners, timers, cover, run, restored} = page();
  assert.equal(run(), true);
  assert.equal(cover.attached, true);
  const down = new Event('mousedown');
  listeners.get('mousedown')(down);
  assert.deepEqual([down.stopped, down.prevented], [true, true]);
  const menu = new Event('contextmenu');
  menu.preventDefault();
  menu.returnValue = false;
  assert.equal(menu.prevented, false);
  listeners.get('contextmenu')(menu);
  assert.equal(menu.stopped, true);
  assert.equal(restored(), true);
  assert.equal(timers.size, 0);
  const later = new Event('contextmenu');
  later.preventDefault();
  assert.equal(later.prevented, true);
});

test('events the page makes itself pass, and an unanswered click still cleans up', () => {
  const {Event, listeners, timers, run, restored} = page();
  run();
  const own = new Event('contextmenu', false);
  listeners.get('contextmenu')(own);
  own.preventDefault();
  assert.deepEqual([own.stopped, own.prevented], [false, true]);
  for (const timer of [...timers]) timer();
  assert.equal(restored(), true);
});
