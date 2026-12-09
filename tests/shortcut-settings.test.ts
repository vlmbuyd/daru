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
  const {useUndoKeys} = await import('../src/undo');
  const reports: string[] = [];
  function Harness({open = true}: {open?: boolean}) {
    useUndoKeys(message => reports.push(message));
    return open ? React.createElement(ShortcutSettings) : null;
  }
  const undo = async (control = false) => {
    await act(async () => {
      fireEvent.keyDown(document.body, {key: 'ㅋ', code: 'KeyZ', ctrlKey: control, metaKey: !control});
    });
  };
  const globals = {chat: 'Alt+Space', today: 'Alt+Shift+Space'};
  const changes: string[] = [];
  let blocked = '';
  let writing: Promise<void> | undefined;
  let capture: ((value: string) => void) | undefined;
  window.daru = {
    getShortcut: async (name: ShortcutName) => ({accelerator: globals[name], ok: true, message: ''}),
    setShortcut: async (name: ShortcutName, value: string) => {
      changes.push(value);
      if (writing) await writing;
      if (blocked && value === blocked) return {accelerator: globals[name], ok: false, message: '이미 사용 중이에요.'};
      if (value === globals.today) return {accelerator: globals[name], ok: false, message: '오늘 할 일과 겹쳐요.'};
      globals[name] = value;
      return {accelerator: value, ok: true, message: ''};
    },
    onShortcutCaptured: (fn: (value: string) => void) => { capture = fn; return () => { capture = undefined; }; },
  } as unknown as NonNullable<Window['daru']>;
  try {
    const ui = render(React.createElement(Harness));
    assert.equal(ui.container.querySelector('.keys dt')?.textContent, '⌘ Z / Ctrl Z');
    const chat = ui.getByRole('button', {name: '채팅 창 열기 단축키 변경'}) as HTMLButtonElement;
    await waitFor(() => assert.equal(chat.disabled, false));
    fireEvent.click(chat);
    fireEvent.keyDown(document.body, {key: 'ㅏ', code: 'KeyK', altKey: true});
    await waitFor(() => assert.equal(chat.textContent?.includes('K'), true));
    assert.deepEqual(changes, ['Alt+K']);
    fireEvent.click(chat);
    await act(async () => capture!(globals.today));
    await ui.findByText('오늘 할 일과 겹쳐요.');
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
    await undo();
    assert.equal(actionFor('KeyQ'), 'month', 'undo restores the entire pre-reset mapping');
    assert.equal(actionFor('KeyT'), undefined);
    await undo(true);
    assert.equal(actionFor('KeyT'), 'today');
    await undo();
    assert.equal(actionFor('KeyM'), 'month');
    assert.ok(ui.getByLabelText('월간 보기 단축키 M, 바꾸기'));

    fireEvent.click(ui.getByLabelText('월간 보기 단축키 M, 바꾸기'));
    fireEvent.keyDown(document.body, {key: 'w', code: 'KeyW'});
    assert.equal(actionFor('KeyW'), 'month');
    const editKeys = (patch: Record<string, string>) => {
      const key = 'daru.keys.v1';
      localStorage.setItem(key, JSON.stringify({...JSON.parse(localStorage.getItem(key)!), ...patch}));
    };
    editKeys({newItem: 'B'});
    await undo(true);
    assert.equal(actionFor('KeyW'), 'week');
    assert.equal(actionFor('KeyM'), 'month');
    assert.equal(actionFor('KeyB'), 'newItem', 'other changes must survive undo');
    fireEvent.click(ui.getByLabelText('월간 보기 단축키 M, 바꾸기'));
    fireEvent.keyDown(document.body, {key: 'q', code: 'KeyQ'});
    editKeys({month: 'V'});
    await undo();
    assert.equal(actionFor('KeyV'), 'month');
    assert.match(reports.at(-1)!, /다른 곳/);

    // While recording, the field receives the shortcut first, even when Undo has history.
    const count = reports.length;
    fireEvent.click(chat);
    await undo();
    assert.equal(reports.length, count);
    assert.equal(chat.getAttribute('aria-pressed'), 'true');
    assert.equal(globals.chat, 'Alt+K');
    fireEvent.keyDown(document.body, {key: 'Escape', code: 'Escape'});
    await undo();
    assert.equal(globals.chat, 'Alt+Space', 'failed edits never create an undo step');
    assert.ok(chat.textContent?.includes('Space'));

    // Pressing Undo during native registration must wait for that write.
    let finish!: () => void;
    writing = new Promise(resolve => { finish = resolve; });
    fireEvent.click(chat);
    fireEvent.keyDown(document.body, {key: 'P', code: 'KeyP', altKey: true});
    await undo(true);
    assert.equal(changes.at(-1), 'Alt+P');
    await act(async () => { finish(); await writing; writing = undefined; });
    await waitFor(() => assert.equal(changes.at(-1), 'Alt+Space'));
    assert.equal(globals.chat, 'Alt+Space');
    fireEvent.click(ui.getByLabelText('채팅 창 열기 단축키 해제'));
    await waitFor(() => assert.equal(globals.chat, ''));
    blocked = 'Alt+Space';
    await undo();
    assert.match(reports.at(-1)!, /되돌리지 못/);
    assert.equal(globals.chat, '');
    blocked = '';
    await undo();
    assert.equal(globals.chat, 'Alt+Space', 'failed native restores can be retried');

    fireEvent.click(chat);
    fireEvent.keyDown(document.body, {key: 'K', code: 'KeyK', altKey: true});
    await waitFor(() => assert.equal(chat.disabled, false));
    fireEvent.click(ui.getByLabelText('채팅 창 열기 기본값 복원'));
    await waitFor(() => assert.equal(chat.disabled, false));
    ui.rerender(React.createElement(Harness, {open: false}));
    ui.rerender(React.createElement(Harness, {open: true}));
    const reopened = ui.getByLabelText('채팅 창 열기 단축키 변경') as HTMLButtonElement;
    await waitFor(() => assert.equal(reopened.disabled, false));
    await undo(true);
    assert.equal(globals.chat, 'Alt+K');
    assert.ok(reopened.textContent?.includes('K'));
    globals.chat = 'Alt+U';
    await undo();
    assert.equal(globals.chat, 'Alt+U');
    assert.ok(reopened.textContent?.includes('U'));
    assert.match(reports.at(-1)!, /다른 곳/);
  } finally {
    cleanup();
    dom.window.close();
  }
});
