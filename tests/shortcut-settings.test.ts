import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import type {ShortcutName} from '../src/storage';
const {createShortcuts} = createRequire(import.meta.url)('../electron/shortcut.cjs');

test('global edits are serialized, survive restart, and never trigger a popup during recording', async () => {
  const defaults = {chat: 'Alt+Space', today: 'Alt+Shift+Space'};
  const registrations = new Map<string, () => void>();
  let opened = 0;
  let saved = {...defaults};
  let fail = false;
  const start = () => createShortcuts({
    native: {
      register(accelerator: string, run: () => void) {
        if (registrations.has(accelerator)) return false;
        registrations.set(accelerator, run);
        return true;
      },
      unregister: (key: string) => registrations.delete(key),
    },
    commands: {chat: () => opened++, today: () => opened++},
    defaults, saved, persist: async (next: typeof defaults) => {
      if (fail) throw Error('Disk full');
      saved = next;
    },
  });
  let shortcuts = start();
  const received: string[] = [];
  shortcuts.onCapture((value: string) => { received.push(value); return true; });
  registrations.get(defaults.today)!();
  assert.deepEqual(received, [defaults.today]);
  assert.equal(opened, 0);
  assert.equal((await shortcuts.set('chat', defaults.today)).ok, false);
  assert.equal(shortcuts.get('chat').accelerator, defaults.chat);
  shortcuts.onCapture(undefined);
  await Promise.all([shortcuts.set('chat', 'Alt+K'), shortcuts.set('today', 'Control+Shift+1')]);
  assert.deepEqual(saved, {chat: 'Alt+K', today: 'Control+Shift+1'});
  registrations.clear();
  shortcuts = start();
  assert.ok(!registrations.has(defaults.chat));
  registrations.get('Alt+K')!();
  assert.equal(opened, 1);
  fail = true;
  assert.equal((await shortcuts.set('chat', 'Alt+J')).ok, false);
  assert.ok(!registrations.has('Alt+J'));
  assert.ok(registrations.has('Alt+K'));
  assert.equal(shortcuts.get('chat').accelerator, 'Alt+K');
  fail = false;
  assert.ok((await shortcuts.set('today', '')).ok);
  registrations.clear();
  shortcuts = start();
  assert.equal(shortcuts.get('today').accelerator, '');
  assert.deepEqual([...registrations.keys()], ['Alt+K']);
});

test('shortcut recorder catches keys sent to the window, Korean layouts, cancellation and local changes', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://keys.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage,
    Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, act} = await import('@testing-library/react');
  const {ShortcutSettings} = await import('../src/components/ShortcutSettings');
  const {actionFor} = await import('../src/keys');
  const globals = {chat: 'Alt+Space', today: 'Alt+Shift+Space'};
  const changes: string[] = [];
  let capture: ((value: string) => void) | undefined;
  window.daru = {
    getShortcut: async (name: ShortcutName) => ({accelerator: globals[name], ok: true, message: ''}),
    setShortcut: async (name: ShortcutName, value: string) => {
      changes.push(value);
      if (value === globals.today) return {accelerator: globals[name], ok: false, message: '오늘 할 일과 겹쳐요.'};
      globals[name] = value;
      return {accelerator: value, ok: true, message: ''};
    },
    onShortcutCaptured: (fn: (value: string) => void) => { capture = fn; return () => { capture = undefined; }; },
  } as unknown as NonNullable<Window['daru']>;
  try {
    const ui = render(React.createElement(ShortcutSettings));
    const chat = ui.getByRole('button', {name: '채팅 창 열기 단축키 변경'}) as HTMLButtonElement;
    await waitFor(() => assert.ok(!chat.disabled));
    fireEvent.click(chat);
    fireEvent.keyDown(document.body, {key: 'ㅏ', code: 'KeyK', altKey: true});
    await waitFor(() => assert.ok(chat.textContent?.includes('K')));
    assert.deepEqual(changes, ['Alt+K']);
    fireEvent.click(chat);
    await act(async () => capture!(globals.today));
    await waitFor(() => assert.ok(ui.getByText('오늘 할 일과 겹쳐요.')));
    assert.ok(chat.textContent?.includes('K'));
    fireEvent.click(chat);
    fireEvent.keyDown(window, {key: 'Escape', code: 'Escape'});
    assert.equal(chat.getAttribute('aria-pressed'), 'false');
    assert.equal(capture, undefined);
    fireEvent.click(ui.getByRole('button', {name: '월간 보기 단축키 M, 바꾸기'}));
    fireEvent.keyDown(document.body, {key: 'ㅂ', code: 'KeyQ'});
    assert.equal(actionFor('KeyQ'), 'month');
    assert.equal(actionFor('KeyM'), undefined);
    assert.equal(JSON.parse(localStorage.getItem('daru.keys.v1')!).month, 'Q');
    fireEvent.click(ui.getByRole('button', {name: '오늘로 이동 단축키 T, 바꾸기'}));
    assert.equal(ui.getByRole('button', {name: '오늘 할 일 보기 단축키 변경'}).getAttribute('aria-pressed'), 'false');
    fireEvent.keyDown(document.body, {key: 'Delete', code: 'Delete'});
    assert.equal(actionFor('KeyT'), undefined);
    fireEvent.click(ui.getByRole('button', {name: '기본값 복원'}));
    assert.equal(actionFor('KeyM'), 'month');
    assert.equal(actionFor('KeyT'), 'today');
  } finally {
    cleanup();
    dom.window.close();
  }
});
