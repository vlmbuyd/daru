import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {blank, today, type Item} from '../src/domain';
import {reverseRecords} from '../src/undo';
import {emptyProfile} from '../src/profile';

test('undo checks only touched records and restores deleted positions without losing unrelated edits', () => {
  const a = {...blank(), title: '보고서'};
  const b = {...blank(), title: '스터디'};
  const c = {...blank(), title: '추가'};
  const d = {...blank(), title: '다른 창에서 입력'};
  const done = {...a, done: true};
  const reverse = reverseRecords([a, b], [done, c])!;
  assert.deepEqual(reverse([done, c, d]), [a, b, d]);
  assert.equal(reverse([{...done, title: '외부 변경'}, c]), null);
  assert.equal(reverse([done, b, c]), null);
  assert.equal(reverseRecords([a], [{...a}]), undefined);
});

test('Ctrl+Z and ⌘Z step back through calendar, recurring items, settings and chat in order', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://undo.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  Object.defineProperty(window, 'innerWidth', {value: 1520});
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const recordKey = 'daru.preview.records.v1';
  const profileKey = 'daru.preview.profile.v1';
  const prefsKey = 'daru.preview.prefs.v1';
  const read = (): Item[] => JSON.parse(localStorage.getItem(recordKey)!);
  const prefs = () => JSON.parse(localStorage.getItem(prefsKey)!);
  const profile = () => JSON.parse(localStorage.getItem(profileKey)!);
  const date = today();
  const entry = {...blank(date, '13:00'), title: '발표', category: '공부'};
  localStorage.setItem(recordKey, JSON.stringify([entry]));
  localStorage.setItem(profileKey, JSON.stringify({...emptyProfile(), name: '', routines: [], learnedAt: date}));
  localStorage.setItem(prefsKey, JSON.stringify({panelOpen: false, sound: false, morning: {enabled: false}}));
  localStorage.setItem('daru.agent.greeted', date);
  const ui = render(React.createElement(App));
  const button = (name: string) => ui.getByRole('button', {name});
  const click = (name: string) => fireEvent.click(button(name));
  const ctrlZ = (el: HTMLElement = document.body) => fireEvent.keyDown(el, {key: 'z', code: 'KeyZ', ctrlKey: true});
  const cmdZ = () => fireEvent.keyDown(document.body, {key: 'ㅋ', code: 'KeyZ', metaKey: true});
  const column = () => within(ui.container.querySelector<HTMLElement>('[data-col-date="' + date + '"]')!);
  try {
    await ui.findByRole('checkbox', {name: '발표 완료'});
    fireEvent.click(column().getByRole('checkbox', {name: '발표 완료'}));
    fireEvent.click(column().getByRole('checkbox', {name: '저녁 식사 완료'}));
    await waitFor(() => assert.equal(read().length, 2));
    fireEvent.click(column().getByRole('button', {name: '저녁 식사 수정'}));
    click('삭제');
    await waitFor(() => assert.equal(profile().daily.skipped.length, 1));
    await waitFor(() => assert.ok(!ui.queryByRole('dialog')));
    assert.equal(read().length, 1);
    cmdZ();
    await waitFor(() => assert.equal(profile().daily.skipped.length, 0));
    assert.equal(read().length, 2);
    ctrlZ();
    await waitFor(() => assert.equal(read().length, 1));
    assert.equal(read()[0].done, true);
    click('작은 달력 접기');
    assert.equal(prefs().miniOpen, false);
    click('설정');
    click('학습·성장 분류 수정');
    const name = ui.getByLabelText('분류 이름');
    fireEvent.change(name, {target: {value: '학습'}});
    assert.equal(ctrlZ(name), true);
    assert.equal(prefs().miniOpen, false);
    click('분홍');
    click('저장');
    assert.equal(prefs().categoryLabels['공부'], '학습');
    assert.equal(prefs().palette['공부'], '#CE8FAC');
    click('루틴');
    fireEvent.click(await ui.findByRole('switch', {name: '점심 식사 매일 표시'}));
    await waitFor(() => assert.equal(profile().daily.slots.lunch.on, false));
    ctrlZ();
    await waitFor(() => assert.equal(profile().daily.slots.lunch.on, true));
    cmdZ();
    await waitFor(() => assert.equal(prefs().categoryLabels['공부'], '학습·성장'));
    assert.notEqual(prefs().palette['공부'], '#D381A0');
    click('다루');
    const input = ui.getByLabelText('다루에게 말하기');
    fireEvent.change(input, {target: {value: '내일 오후 4시 발표 회의'}});
    click('보내기');
    await waitFor(() => assert.equal(read().length, 2));
    await ui.findByText(/발표 회의.*저장했어요/);
    assert.equal(ctrlZ(input), false);
    await waitFor(() => assert.equal(read().length, 1));
    await waitFor(() => assert.ok(ui.container.querySelector('.msg-changes.is-undone')));
    ctrlZ();
    cmdZ();
    await waitFor(() => assert.equal(prefs().miniOpen, true));
    await waitFor(() => assert.deepEqual(read(), [entry]));
  } finally { cleanup(); dom.window.close(); }
});
