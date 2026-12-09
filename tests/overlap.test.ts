import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, today, type Item} from '../src/domain';
import {PREFS_KEY} from '../src/prefs';

test('empty side lane shares day layout, cancels cleanly and creates only on the real day before or after midnight', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://overlap.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const date = today(), next = addDays(date, 1);
  const event = (date: string, time: string, title: string) => ({...blank(date, time), duration: 90, title, category: '공부'});
  const early = event(date, '00:30', '새벽 일정');
  const late = event(next, '01:00', '수업');
  const first = event(date, '10:00', '세미나'), second = event(date, '10:30', '면담');
  const key = 'daru.preview.records.v1';
  const original = [early, late, first, second];
  localStorage.setItem(key, JSON.stringify(original));
  localStorage.setItem(PREFS_KEY, JSON.stringify({hourHeight: 60, nextMorningOpen: true, sound: false, panelOpen: false, morning: {enabled: false}}));
  localStorage.setItem('daru.preview.profile.v1', JSON.stringify({daily: {slots: {sleep: {on: false, start: '00:00', end: '07:30'}}}}));
  const records = () => JSON.parse(localStorage.getItem(key)!) as Item[];
  const ui = render(React.createElement(App));
  const column = (day: string) => ui.container.querySelector<HTMLElement>(`[data-col-date="${day}"]`)!;
  const card = (x: Item, day = date) => column(day).querySelector<HTMLElement>(`[data-item-id="${x.id}"]`)!;
  const add = (x: Item) => card(x).querySelector<HTMLButtonElement>('.ev-overlap')!;
  const preview = () => column(date).querySelector<HTMLElement>('.ev-new');
  const drag = (x: Item, from: number, to: number) => {
    fireEvent.pointerDown(add(x), {pointerType: 'mouse', button: 0, clientY: from});
    fireEvent.pointerMove(window, {pointerType: 'mouse', clientY: to});
  };
  const editor = () => within(ui.getByRole('dialog', {name: '새 항목'}));
  const checkTime = (day: string, start: string, end: string) => {
    for (const [name, value] of [['날짜', day], ['시작', start], ['종료', end]]) {
      assert.equal((editor().getByLabelText(name) as HTMLInputElement).value, value);
    }
    assert.equal((editor().getByLabelText('제목') as HTMLInputElement).value, '');
  };
  const save = async (title: string) => {
    fireEvent.change(editor().getByLabelText('제목'), {target: {value: title}});
    fireEvent.click(editor().getByRole('button', {name: '확인하고 저장'}));
    await waitFor(() => assert.equal(Boolean(ui.queryByRole('dialog')), false));
    return records().find(x => x.title === title)!;
  };
  try {
    await waitFor(() => assert.equal(add(early)?.disabled, false));
    for (const event of [early, late, first, second]) {
      const face = card(event).querySelector('.ev-face')!;
      assert.ok(face.querySelector('.ev-check') && face.querySelector('.ev-grip-bottom'));
      assert.equal(face.nextElementSibling, add(event));
      assert.equal(add(event).childNodes.length, 0);
      assert.ok(add(event).getAttribute('aria-label')?.includes('시간에 일정 추가'));
    }
    fireEvent.click(add(late));
    checkTime(next, '01:00', '02:30');
    fireEvent.click(editor().getByRole('button', {name: '취소'}));
    await waitFor(() => assert.equal(Boolean(ui.queryByRole('dialog')), false));
    assert.deepEqual(records(), original);

    drag(first, 645, 675);
    for (const x of [card(first), card(second), preview()!]) assert.match(x.style.width, /33\.3/);
    fireEvent.keyDown(window, {key: 'Escape'});
    fireEvent.pointerUp(window);
    assert.equal(Boolean(preview()), false);
    assert.equal(Boolean(ui.queryByRole('dialog')), false);
    assert.match(card(first).style.width, /50%/);
    drag(early, 45, 90);
    assert.match(preview()!.style.width, /50%/);
    assert.match(card(early).style.width, /50%/);
    assert.notEqual(card(early).style.left, preview()!.style.left);
    fireEvent.pointerCancel(window);
    assert.equal(Boolean(preview()), false);
    assert.deepEqual(records(), original);

    drag(early, 90, 45);
    fireEvent.pointerUp(window);
    checkTime(date, '00:45', '01:30');
    assert.equal(preview()?.querySelector('.ev-meta')?.textContent, '00:45–01:30');
    const added = await save('독서');
    assert.equal(preview(), null);
    assert.deepEqual([added.date, added.time, added.duration], [date, '00:45', 45]);
    assert.match(card(added).style.width, /50%/);
    fireEvent.click(ui.getByLabelText('0시–7시 접기'));
    const from = parseFloat(ui.getByTestId(`slot-${date}-25`).style.top) + 15;
    drag(late, from, from + 45);
    assert.equal(Boolean(preview()!.closest('.tl-next-items')), true);
    assert.equal(preview()!.querySelector('.ev-meta')?.textContent, '01:15–02:00');
    assert.match(preview()!.style.width, /50%/);
    assert.match(card(late).style.width, /50%/);
    fireEvent.pointerUp(window);
    checkTime(next, '01:15', '02:00');
    assert.ok(preview()?.closest('.tl-next-items'));
    const after = await save('야간 연습');
    assert.deepEqual([after.date, after.time, after.duration], [next, '01:15', 45]);
    fireEvent.click(ui.getByLabelText('0시–7시 펼치기'));
    assert.ok(card(after) && card(after, next));
    assert.equal(records().filter(x => x.id === after.id).length, 1);
    assert.deepEqual(records().slice(0, original.length), original);
    fireEvent.click(card(after, next).querySelector('.ev-check')!);
    await waitFor(() => assert.equal(card(after).querySelector<HTMLInputElement>('.ev-check')!.checked, true));
  } finally {
    cleanup();
    dom.window.close();
  }
});
