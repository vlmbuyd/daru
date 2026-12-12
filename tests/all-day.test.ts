import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, shortDate, today, type Item} from '../src/domain';
import {PREFS_KEY} from '../src/prefs';

test('the row above the hours keeps deadlines and important things; plain untimed tasks wait in 날짜별 할 일', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://rows.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {cleanup, fireEvent, render, waitFor, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const date = today(), tomorrow = addDays(date, 1), later = addDays(date, 2);
  const row = (title: string, time = '', day = date) => ({...blank(day, time), title, category: '공부'});
  const due = {...row('원고 제출', '15:00'), deadline: true, dueTime: '18:30'};
  const inferred = row('신청 마감');
  const important = {...row('비자 서류 챙기기'), priority: '높음' as const};
  const task = row('준비물 챙기기');
  const many = Array.from({length: 13}, (_, index) => ({...row(`과제 ${String(index + 1).padStart(2, '0')}`, '', tomorrow), deadline: true}));
  const key = 'daru.preview.records.v1';
  localStorage.setItem(key, JSON.stringify([
    due, inferred, important, task, ...many, row('약속', '17:00'), {...row('숨은 메모'), kind: 'note'},
  ]));
  localStorage.setItem(PREFS_KEY, JSON.stringify({hourHeight: 60, panelOpen: true, panelView: 'today', sound: false, morning: {enabled: false}}));
  const records = () => JSON.parse(localStorage.getItem(key)!) as Item[];
  const read = (x: Item) => records().find(item => item.id === x.id)!;
  const ui = render(React.createElement(App));
  const lane = () => ui.container.querySelector<HTMLElement>('.tl-lane.is-due')!;
  const cell = (d = date) => lane().querySelector<HTMLElement>(`[data-allday-date="${d}"]`)!;
  const dialog = () => within(ui.getByRole('dialog'));
  const save = async (title: string) => {
    fireEvent.change(dialog().getByLabelText('제목'), {target: {value: title}});
    fireEvent.click(dialog().getByRole('button', {name: /저장$|^완료$/}));
    await waitFor(() => assert.equal(Boolean(ui.queryByRole('dialog')), false));
  };
  const drag = (source: HTMLElement, x: number, y: number) => {
    fireEvent.pointerDown(source, {pointerType: 'mouse', button: 0, clientX: 10, clientY: 10});
    fireEvent.pointerMove(window, {pointerType: 'mouse', clientX: x, clientY: y});
    fireEvent.pointerUp(window, {pointerType: 'mouse', clientX: x, clientY: y});
  };
  try {
    await waitFor(() => assert.equal((ui.getByTestId(`slot-${date}-15`) as HTMLButtonElement).disabled, false));
    // One row only: the old 할 일 row is gone so the hours get the height.
    assert.equal(ui.container.querySelectorAll('.tl-lane').length, 1);
    assert.equal(ui.container.querySelector('.tl-lane.is-task'), null);
    assert.equal(cell().querySelectorAll('.tl-lane-card').length, 1);
    fireEvent.click(ui.getByLabelText(`${shortDate(date)} 이벤트·마감 2개 더 보기`));
    assert.equal(cell().querySelectorAll('.tl-lane-card').length, 3);
    assert.ok(within(cell()).getByLabelText('신청 마감 수정'));
    assert.ok(within(cell()).getByLabelText('비자 서류 챙기기 수정'));
    assert.equal(within(cell()).queryByLabelText('준비물 챙기기 수정'), null);
    // The plain task is in the panel's 날짜별 할 일 tab.
    const panel = within(ui.getByRole('complementary', {name: '할 일 패널'}));
    assert.equal(panel.getByRole('tab', {name: /^날짜별 할 일/}).getAttribute('aria-selected'), 'true');
    assert.ok(panel.getByRole('button', {name: '준비물 챙기기 수정'}));

    const check = () => within(cell()).getByLabelText('18:30 원고 제출 완료') as HTMLInputElement;
    fireEvent.click(check());
    await waitFor(() => assert.equal(read(due).done, true));
    fireEvent.click(check());
    await waitFor(() => assert.equal(read(due).done, false));
    fireEvent.click(within(cell()).getByLabelText('신청 마감 수정'));
    await save('신청서 마감');
    assert.equal(read(inferred).title, '신청서 마감');

    fireEvent.click(ui.getByLabelText('이벤트·마감 목록 접기'));
    assert.equal(cell().querySelectorAll('.tl-lane-card').length, 0);
    fireEvent.click(ui.getByLabelText(`${shortDate(date)} 이벤트·마감 3개 펼치기`));
    fireEvent.click(ui.getByLabelText(`${shortDate(tomorrow)} 이벤트·마감 12개 더 보기`));
    assert.equal(cell(tomorrow).querySelectorAll('.tl-lane-card').length, 13);
    assert.equal(lane().style.getPropertyValue('--lane-lines'), '5');
    fireEvent.click(ui.getByLabelText(`${shortDate(tomorrow)} 이벤트·마감 줄이기`));
    assert.equal(cell(tomorrow).querySelectorAll('.tl-lane-card').length, 1);

    fireEvent.click(within(cell(later)).getByLabelText(`${shortDate(later)} 이벤트·마감 추가`));
    assert.equal(dialog().getByRole('button', {name: '마감'}).getAttribute('aria-pressed'), 'false');
    await save('접수');
    const created = records().find(x => x.title === '접수')!;
    assert.deepEqual([created.date, created.time, created.priority], [later, '', '높음']);

    const bounds = (element: HTMLElement, x: number, y: number, h = 50) => {
      element.getBoundingClientRect = () => new dom.window.DOMRect(x, y, 100, h);
    };
    bounds(cell(), 0, 0);
    bounds(cell(tomorrow), 100, 0);
    bounds(ui.container.querySelector('[data-timeline-scroll]')!, 0, 100, 1440);
    bounds(ui.container.querySelector(`[data-col-date="${date}"]`)!, 0, 100, 1440);
    // Moving a deadline along the row keeps its precise time; an important task stays important, not a deadline.
    drag(within(cell()).getByLabelText('18:30 원고 제출 수정'), 125, 20);
    await waitFor(() => assert.equal(read(due).date, tomorrow));
    assert.deepEqual([read(due).time, read(due).dueTime], ['15:00', '18:30']);
    drag(within(cell()).getByLabelText('비자 서류 챙기기 수정'), 125, 20);
    await waitFor(() => assert.equal(read(important).date, tomorrow));
    assert.equal(!!read(important).deadline, false);
    // Dropped on the hours, an important task gets a time and leaves the row.
    bounds(cell(tomorrow), 100, 0);
    bounds(ui.container.querySelector(`[data-col-date="${date}"]`)!, 0, 100, 1440);
    drag(within(cell()).getByLabelText('신청서 마감 수정'), 50, 700);
    await waitFor(() => assert.equal(read(inferred).time, '10:00'));
    fireEvent.keyDown(document.body, {code: 'KeyZ', key: 'z', metaKey: true});
    await waitFor(() => assert.equal(read(inferred).time, ''));
  } finally {
    cleanup();
    dom.window.close();
  }
});
