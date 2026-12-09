import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {defaultPrefs, loadPrefs, PREFS_KEY, savePrefs} from '../src/prefs';
import {emptyProfile} from '../src/profile';

const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://morning-prefs.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  localStorage: dom.window.localStorage, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  requestAnimationFrame: dom.window.requestAnimationFrame, cancelAnimationFrame: dom.window.cancelAnimationFrame,
});
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = await import('react');
const {render, cleanup, fireEvent, waitFor, within} = await import('@testing-library/react');
const {RoutinesView} = await import('../src/components/RoutinesView');

test('legacy settings use the first visit, and malformed morning preferences fall back field by field', () => {
  localStorage.clear();
  const defaults = {enabled: true, mode: 'first', time: '08:00'};
  assert.deepEqual(defaultPrefs().morning, defaults);
  for (const morning of [undefined, true, null, {}, {enabled: 'false', mode: 'never', time: '25:10'}]) {
    localStorage.setItem(PREFS_KEY, JSON.stringify({sound: false, morning}));
    assert.deepEqual(loadPrefs().morning, defaults);
    assert.equal(loadPrefs().sound, false);
  }
  for (const invalid of ['8:00', '00:60', '24:00', '08:00:00', 800, null, ['09:00']]) {
    localStorage.setItem(PREFS_KEY, JSON.stringify({morning: {enabled: false, mode: 'time', time: invalid}}));
    assert.deepEqual(loadPrefs().morning, {enabled: false, mode: 'time', time: '08:00'});
  }
  for (const time of ['00:00', '05:00', '23:59']) {
    const morning = {enabled: true, mode: 'time' as const, time};
    savePrefs({...defaultPrefs(), morning});
    assert.deepEqual(loadPrefs().morning, morning);
  }
});

test('morning modal preferences survive reopening and allow manual opening without touching chat reminders', async () => {
  localStorage.clear();
  let opened = 0, profileWrites = 0, remindersRun = 0;
  const profile = emptyProfile();
  Object.assign(window, {daru: {
    getProfile: async () => profile, onProfileChanged: () => () => {},
    setProfile: async () => { profileWrites++; return profile; },
  }});
  function Harness() {
    const [prefs, setPrefs] = React.useState(loadPrefs);
    return React.createElement(RoutinesView, {
      morning: prefs.morning, onRun: () => { remindersRun++; }, onMorningOpen: () => { opened++; },
      onMorningChange: morning => {
        const next = {...prefs, morning};
        setPrefs(next);
        savePrefs(next);
      },
    });
  }
  let ui = render(React.createElement(Harness));
  const region = () => within(ui.getByRole('region', {name: '아침 브리핑'}));
  const toggle = () => region().getByRole('switch', {name: '아침 브리핑 창 자동으로 열기'});
  const time = () => region().getByLabelText('아침 브리핑 시간') as HTMLInputElement;
  const choose = (name: string) => fireEvent.click(region().getByRole('radio', {name}));
  try {
    const reminder = await ui.findByRole('switch', {name: '아침 오늘 할 일 브리핑 켜기'});
    assert.equal(reminder.getAttribute('aria-checked'), 'true');
    assert.ok(region().getByText(/오전 5시 이후.*하루 한 번/));
    assert.ok(region().getByText(/채팅 알림.*따로/));
    choose('시간 지정');
    assert.equal(time().value, '08:00');
    fireEvent.change(time(), {target: {value: '09:25'}});
    assert.deepEqual(loadPrefs().morning, {enabled: true, mode: 'time', time: '09:25'});
    fireEvent.change(time(), {target: {value: ''}});
    assert.equal(loadPrefs().morning.time, '09:25');
    fireEvent.click(toggle());
    assert.equal(time().disabled, true);
    assert.equal(reminder.getAttribute('aria-checked'), 'true');
    fireEvent.click(region().getByRole('button', {name: '지금 열기'}));
    assert.equal(opened, 1);
    assert.equal(loadPrefs().morning.enabled, false);
    cleanup();
    ui = render(React.createElement(Harness));
    assert.equal(toggle().getAttribute('aria-checked'), 'false');
    assert.equal(time().value, '09:25');
    fireEvent.click(toggle());
    choose('처음 사용할 때');
    assert.equal(region().queryByLabelText('아침 브리핑 시간'), null);
    assert.deepEqual(loadPrefs().morning, {enabled: true, mode: 'first', time: '09:25'});
    assert.equal(profileWrites, 0);
    assert.equal(remindersRun, 0);
  } finally {
    cleanup();
    delete window.daru;
  }
});

test('the app opens a manual briefing while automatic opening is off and undoes the preference separately', async () => {
  localStorage.clear();
  localStorage.setItem(PREFS_KEY, JSON.stringify({morning: {enabled: false, mode: 'time', time: '09:15'}}));
  const {App} = await import('../src/App');
  const ui = render(React.createElement(App));
  try {
    await ui.findByLabelText('보기');
    fireEvent.click(ui.getByRole('button', {name: '루틴'}));
    const card = within(ui.getByRole('region', {name: '아침 브리핑'}));
    assert.equal(ui.queryByRole('dialog'), null);
    fireEvent.click(card.getByRole('button', {name: '지금 열기'}));
    const modal = await ui.findByRole('dialog');
    fireEvent.click(within(modal).getByRole('button', {name: '브리핑 닫기'}));
    assert.equal(loadPrefs().morning.enabled, false);
    fireEvent.click(card.getByRole('switch'));
    assert.equal(loadPrefs().morning.enabled, true);
    fireEvent.keyDown(document.body, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() => assert.deepEqual(loadPrefs().morning, {enabled: false, mode: 'time', time: '09:15'}));
  } finally { cleanup(); }
});
