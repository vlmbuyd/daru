import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {blank, today, type Item} from '../src/domain';
import {defaultPrefs, loadPrefs, PREFS_KEY, savePrefs} from '../src/prefs';
import {emptyProfile} from '../src/profile';
import {hapticStep} from '../src/haptics';

const dom = new JSDOM('<body></body>', {url:'https://haptic.invalid', pretendToBeVisual:true});
Object.assign(globalThis, {
  window:dom.window, document:dom.window.document, HTMLElement:dom.window.HTMLElement, localStorage:dom.window.localStorage,
  requestAnimationFrame:dom.window.requestAnimationFrame, cancelAnimationFrame:dom.window.cancelAnimationFrame,
  Event:dom.window.Event, StorageEvent:dom.window.StorageEvent,
});
dom.window.HTMLElement.prototype.scrollIntoView = () => {};

test('feedback defaults on for an old profile, honors the saved preference, and tolerates unavailable hardware', () => {
  localStorage.setItem(PREFS_KEY, JSON.stringify({sound:false}));
  assert.equal(loadPrefs().haptics, true);
  let count = 0;
  window.daru = {hapticStep: async () => { count++; }} as Window['daru'];
  hapticStep();
  savePrefs({...defaultPrefs(), haptics:false});
  hapticStep();
  assert.equal(count, 1);
  savePrefs(defaultPrefs());
  window.daru!.hapticStep = async () => { throw Error('unsupported'); };
  assert.doesNotThrow(hapticStep);
  window.daru!.hapticStep = () => { throw Error('detached'); };
  assert.doesNotThrow(hapticStep);
  window.daru = undefined;
  assert.doesNotThrow(hapticStep);
});

test('only saved completion, movement and resizing give feedback, never cancel, failure, reload or undo', async () => {
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within, act} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const date = today();
  localStorage.clear();
  localStorage.setItem(PREFS_KEY, JSON.stringify({panelOpen:false, morning:{enabled:false}, sound:false}));
  localStorage.setItem('daru.agent.greeted', date);
  let records: Item[] = [{...blank(date, '14:00'), title:'팀 보고', category:'공부'}];
  let failed = false, count = 0;
  let reload = () => {};
  const empty = () => () => {};
  window.daru = {
    hapticStep: async () => { count++; },
    read: async () => records, location: async () => '',
    write: async (next: Item[]) => { if (failed) throw Error('save failed'); records = next; },
    getProfile: async () => ({...emptyProfile(), name:'가람', routines:[], learnedAt:date}),
    getReminders: async () => ({on:false, lead:10}),
    onRecordsChanged: (fn: () => void) => { reload = fn; return () => {}; },
    modelStatus: async () => ({connected:false}), updates: async () => ({phase:'disabled'}),
    pendingRoutines: async () => [], onChatOpen: empty, onItemOpen: empty, onProfileChanged: empty, onRoutineFired: empty,
  } as unknown as Window['daru'];
  const ui = render(React.createElement(App));
  const column = () => within(ui.container.querySelector<HTMLElement>('[data-col-date="' + date + '"]')!);
  const done = () => fireEvent.click(column().getByRole('checkbox', {name:'팀 보고 완료'}));
  const title = () => column().getByRole('button', {name:'팀 보고 수정'});
  const undo = () => fireEvent.keyDown(document.body, {key:'z', code:'KeyZ', ctrlKey:true});
  try {
    await ui.findByRole('checkbox', {name:'팀 보고 완료'});
    assert.equal(count, 0);
    done();
    await waitFor(() => assert.equal(count, 1));
    assert.equal(records[0].done, true);
    done();
    await waitFor(() => assert.equal(records[0].done, false));
    assert.equal(count, 1);
    failed = true;
    done();
    await waitFor(() => assert.ok(ui.getByText(/save failed/)));
    assert.equal(count, 1);
    failed = false;
    await act(async () => { reload(); });
    assert.equal(count, 1);
    fireEvent.pointerDown(title(), {pointerType:'mouse', button:0, clientX:20, clientY:80});
    fireEvent.pointerMove(window, {pointerType:'mouse', clientX:20, clientY:140});
    fireEvent.pointerCancel(window);
    assert.equal(count, 1);
    fireEvent.keyDown(title(), {key:'ArrowDown', altKey:true});
    await waitFor(() => assert.equal(count, 2));
    assert.equal(records[0].time, '14:15');
    fireEvent.keyDown(title(), {key:'ArrowDown', altKey:true, shiftKey:true});
    await waitFor(() => assert.equal(count, 3));
    assert.equal(records[0].duration, 75);
    undo();
    await waitFor(() => assert.equal(records[0].duration, 60));
    assert.equal(count, 3);
    const rail = within(ui.container.querySelector('.rail')!);
    fireEvent.click(rail.getByRole('button', {name:'설정'}));
    fireEvent.click(ui.getByRole('switch', {name:'트랙패드 햅틱'}));
    await waitFor(() => assert.equal(loadPrefs().haptics, false));
    fireEvent.click(rail.getByRole('button', {name:'내 할 일'}));
    done();
    await waitFor(() => assert.equal(records[0].done, true));
    await act(async () => {});
    assert.equal(count, 3);
  } finally { cleanup(); window.daru = undefined; dom.window.close(); }
});
