import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, mondayOf, today, type Item} from '../src/domain';
import {loadPrefs, PREFS_KEY} from '../src/prefs';

test('resizing keeps the requested view and a panel drag commits only its final position', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://split-test.invalid', pretendToBeVisual: true});
  const {window} = dom;
  let width = 720, measure = () => {};
  class Observer {
    constructor(private update: () => void) {}
    observe(el: HTMLElement) {
      if (!el.matches('.timeline')) return;
      Object.defineProperty(el, 'clientWidth', {get: () => width, configurable: true});
      measure = this.update;
      measure();
    }
    disconnect() {}
  }
  Object.assign(globalThis, {window, document: window.document, HTMLElement: window.HTMLElement, Event: window.Event,
    StorageEvent: window.StorageEvent, localStorage: window.localStorage, ResizeObserver: Observer,
    requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame});
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperty(window, 'innerWidth', {value: 1300});
  const React = await import('react');
  const {act, render, fireEvent, waitFor, cleanup} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const date = today(), key = 'daru.preview.records.v1';
  const task = {...blank(addDays(date, 2), '09:00'), title: '발표 초안', kind: 'task', category: '공부'};
  localStorage.setItem(key, JSON.stringify([task]));
  localStorage.setItem(PREFS_KEY, JSON.stringify({panelOpen: true, panelView: 'upcoming', panelWidth: 300,
    morning: {enabled: false}, sound: false, hourHeight: 60, miniOpen: false}));
  const saved = () => (JSON.parse(localStorage.getItem(key)!) as Item[]).find(x => x.id === task.id)!;
  let ui = render(React.createElement(App));
  const col = () => [...ui.container.querySelectorAll<HTMLElement>('[data-col-date]')];
  const splitter = () => ui.container.querySelector<HTMLElement>('[role=separator][aria-label="할 일 패널 너비"]')!;
  const mode = () => ui.getByLabelText('보기') as HTMLSelectElement;
  const changeWidth = (size: number) => act(() => { width = size; measure(); });
  const undo = () => fireEvent.keyDown(document.body, {key: 'z', code: 'KeyZ', metaKey: true});
  const row = () => ui.container.querySelector<HTMLElement>('.panel .task')!;
  try {
    await waitFor(() => assert.ok(row()));
    assert.equal(col().length, 5);
    fireEvent.pointerDown(splitter(), {button: 0, clientX: 950});
    fireEvent.pointerMove(globalThis.window, {clientX: 790});
    assert.equal(splitter().getAttribute('aria-valuenow'), '460');
    assert.equal(loadPrefs().panelWidth, 300);
    fireEvent.keyDown(globalThis.window, {key: 'Escape'});
    assert.equal(splitter().getAttribute('aria-valuenow'), '300');
    fireEvent.pointerDown(splitter(), {button: 0, clientX: 950});
    fireEvent.pointerMove(globalThis.window, {clientX: 760});
    fireEvent.pointerUp(globalThis.window, {clientX: 750});
    assert.equal(loadPrefs().panelWidth, 500);
    fireEvent.keyDown(splitter(), {key: 'ArrowLeft'});
    assert.equal(loadPrefs().panelWidth, 516);
    undo();
    await waitFor(() => assert.equal(loadPrefs().panelWidth, 500));
    changeWidth(490);
    assert.equal(col().length, 3);
    assert.equal(col()[0].dataset.colDate, date);
    changeWidth(360);
    assert.equal(col().length, 1);
    assert.equal(mode().value, '5day');
    changeWidth(760);
    assert.equal(col().length, 5);
    fireEvent.click(ui.getByRole('button', {name: '하루 목록'}));
    width = 360;
    fireEvent.click(ui.getByRole('button', {name: '시간표'}));
    assert.equal(col().length, 1);
    changeWidth(760);
    fireEvent.change(mode(), {target: {value: 'week'}});
    assert.equal(col()[0].dataset.colDate, mondayOf(date));
    changeWidth(490);
    assert.equal(col().length, 3);
    assert.equal(col()[0].dataset.colDate, date);
    changeWidth(360);
    assert.equal(col().length, 1);
    assert.equal(mode().value, 'week');
    changeWidth(760);
    assert.equal(col().length, 7);
    assert.equal(col()[0].dataset.colDate, mondayOf(date));
    cleanup();
    ui = render(React.createElement(App));
    await waitFor(() => assert.ok(row()));
    assert.equal(splitter().getAttribute('aria-valuenow'), '500');

    const rect = (el: HTMLElement, left: number, right: number) => {
      el.getBoundingClientRect = () => ({left, right, top: 0, bottom: 1440} as DOMRect);
    };
    col().forEach((el, i) => rect(el, i * 120, (i + 1) * 120));
    rect(ui.container.querySelector('.tl-scroll')!, 0, 600);
    const source = () => fireEvent.pointerDown(row(), {button: 0, clientX: 990, clientY: 110, pointerType: 'mouse'});
    const move = (x: number, y: number) => fireEvent.pointerMove(globalThis.window, {clientX: x, clientY: y});
    const drop = (x: number, y: number) => fireEvent.pointerUp(globalThis.window, {clientX: x, clientY: y});
    const ghost = () => ui.container.querySelector<HTMLElement>('.drag-ghost');
    source();
    move(119, 600);
    assert.ok(ghost()?.textContent?.includes(task.title));
    const position = ghost()?.style.transform;
    assert.ok(col()[0].hasAttribute('data-drop-here'));
    move(121, 602);
    assert.ok(col()[1].hasAttribute('data-drop-here'));
    assert.notEqual(ghost()?.style.transform, position);
    assert.equal(col()[0].querySelector('[data-item-id="' + task.id + '"]'), null);
    assert.deepEqual(saved(), task);
    fireEvent.keyDown(globalThis.window, {key: 'Escape'});
    assert.equal(ghost(), null);
    assert.equal(ui.container.querySelector('[data-drop-here]'), null);
    source();
    move(230, 615);
    drop(910, 620);
    assert.deepEqual(saved(), task, 'dropping outside the calendar cancels');
    rect(ui.container.querySelector('.panel')!, 390, 1000);
    source();
    move(240, 615);
    drop(450, 615);
    assert.deepEqual(saved(), task, 'an overlay panel blocks drops on the calendar beneath it');
    source();
    move(119, 610);
    drop(120, 639);
    await waitFor(() => assert.deepEqual([saved().date, saved().time], [addDays(date, 1), '10:45']));
    assert.equal(ghost(), null);
    assert.equal(ui.container.querySelector('[data-drop-here]'), null);
    assert.equal(JSON.parse(localStorage.getItem(key)!).length, 1);

    // A timed task can return to its own day in the panel, even when the release crosses the panel edge.
    const timelineTask = () => ui.container.querySelector<HTMLElement>(`.ev[data-item-id="${task.id}"] .ev-body`)!;
    rect(ui.container.querySelector('.panel')!, 850, 1300);
    fireEvent.pointerDown(timelineTask(), {button: 0, clientX: 180, clientY: 645, pointerType: 'mouse'});
    move(200, 645);
    move(900, 645);
    assert.ok(ui.container.querySelector('.panel[data-returning]'));
    assert.equal(ui.container.querySelector('[data-trash]'), null, 'the panel edge cannot delete a returning task');
    move(840, 645);
    assert.equal(ui.container.querySelector('.panel[data-returning]'), null);
    drop(900, 645);
    await waitFor(() => assert.equal(saved().time, ''));
    assert.deepEqual([saved().id, saved().date, saved().duration], [task.id, addDays(date, 1), task.duration]);
    await waitFor(() => assert.equal(ui.getByRole('tab', {name: /^날짜별 할 일/}).getAttribute('aria-selected'), 'true'));
    assert.match(row().textContent!, /발표 초안.*시간 미정/);

    // A quick memo joins the schedule as one task, including its original identity.
    fireEvent.change(ui.getByLabelText('생각나는 일'), {target: {value: '자료 정리'}});
    fireEvent.click(ui.getByRole('button', {name: '메모에 담기'}));
    await waitFor(() => assert.ok(row()?.textContent?.includes('자료 정리')));
    const memo = () => (JSON.parse(localStorage.getItem(key)!) as Item[]).filter(x => x.title === '자료 정리');
    const note = memo()[0];
    assert.equal(note.kind, 'note');
    source();
    move(300, 780);
    assert.equal(memo()[0].kind, 'note');
    drop(300, 780);
    await waitFor(() => assert.equal(memo()[0].kind, 'task'));
    assert.equal(memo().length, 1);
    assert.deepEqual([memo()[0].id, memo()[0].date, memo()[0].time], [note.id, addDays(date, 2), '13:00']);
  } finally {
    cleanup();
    window.close();
  }
});
