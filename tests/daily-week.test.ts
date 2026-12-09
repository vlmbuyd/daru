import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {dailyItems} from '../src/daily';
import {emptyProfile} from '../src/profile';
import {PREFS_KEY} from '../src/prefs';

test('an open timetable rolls over on Monday in Seoul and a skipped occurrence stays gone after restart', async t => {
  const sunday = '2026-12-13', monday = '2026-12-14', nextWeek = '2026-12-21';
  t.mock.timers.enable({apis:['Date'], now:Date.parse(sunday + 'T23:59:55+09:00')});
  const dom = new JSDOM('<!doctype html><body></body>', {url:'https://week.invalid', pretendToBeVisual:true});
  Object.assign(globalThis, {
    window:dom.window, document:dom.window.document, HTMLElement:dom.window.HTMLElement,
    localStorage:dom.window.localStorage, Event:dom.window.Event, StorageEvent:dom.window.StorageEvent,
    requestAnimationFrame:dom.window.requestAnimationFrame, cancelAnimationFrame:dom.window.cancelAnimationFrame,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within, act} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const {storage} = await import('../src/storage');
  let midnight: (() => void) | undefined;
  const timeout = window.setTimeout.bind(window);
  t.mock.method(window, 'setTimeout', (fn: TimerHandler, delay: number, ...args: unknown[]) => {
    if (delay === 5000 && typeof fn === 'function') midnight = () => fn(...args);
    return timeout(fn, delay, ...args);
  });
  const profile = {...emptyProfile(), name:'다루', learnedAt:sunday, routines:[]};
  const profileKey = 'daru.preview.profile.v1', key = 'daru.preview.records.v1';
  const [sleep, lunch, dinner] = dailyItems([], profile, [monday], monday);
  const edited = {...dinner, time:'19:00', updatedAt:'2026-12-12T10:00:00Z'};
  const saved = JSON.stringify([sleep, lunch, edited]);
  localStorage.setItem(key, saved);
  localStorage.setItem(profileKey, JSON.stringify(profile));
  localStorage.setItem(PREFS_KEY, JSON.stringify({panelOpen:false, sound:false, morning:{enabled:false}}));
  assert.deepEqual(await storage.read(), [edited]);
  assert.equal(localStorage.getItem(key), saved);
  let ui = render(React.createElement(App));
  const row = (day: string, slot: string) => ui.container.querySelector<HTMLElement>(
    `[data-col-date="${day}"] [data-item-id="daily:${day}:${slot}"]`);
  try {
    await waitFor(() => assert.ok(row(sunday, 'lunch')));
    assert.equal(row(monday, 'lunch'), null);
    assert.ok(row(monday, 'dinner'));
    fireEvent.change(ui.getByLabelText('보기'), {target:{value:'week'}});
    assert.ok(midnight);
    t.mock.timers.setTime(Date.parse(monday + 'T00:00:00+09:00'));
    act(midnight);
    await waitFor(() => assert.ok(row(monday, 'lunch')));
    assert.equal(row(sunday, 'lunch'), null);
    assert.ok(row('2026-12-20', 'lunch'));
    assert.equal(ui.container.querySelector(`[data-item-id="daily:${nextWeek}:lunch"]`), null);
    fireEvent.click(row(monday, 'lunch')!.querySelector('.ev-body')!);
    fireEvent.click(within(ui.getByRole('dialog')).getByRole('button', {name:'삭제'}));
    await waitFor(() => assert.equal(row(monday, 'lunch'), null));
    assert.deepEqual(JSON.parse(localStorage.getItem(profileKey)!).daily.skipped, [lunch.id]);
    cleanup();
    ui = render(React.createElement(App));
    await waitFor(() => assert.ok(row(monday, 'sleep')));
    assert.equal(row(monday, 'lunch'), null);
    assert.ok(row('2026-12-15', 'lunch'));
    assert.match(row(monday, 'dinner')!.textContent!, /19:00/);
    assert.equal(localStorage.getItem(key), saved, 'viewing and skipping a plan leave the old records file untouched');
  } finally {
    cleanup();
    dom.window.close();
  }
});
