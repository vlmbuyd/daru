import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, today, type Item} from '../src/domain';
import {PREFS_KEY, HOUR_MIN, loadPrefs} from '../src/prefs';
import {makeScale, DAY, NEXT_MORNING, snap} from '../src/timeline';

test('the zoom floor fills the measured viewport and preserves the next morning coordinates', () => {
  for (const folded of [false, true]) {
    for (const next of [false, true]) {
      const scale = makeScale(HOUR_MIN, {start: 0, end: 6, folded}, next, 1073);
      assert.ok(Math.abs(scale.y(scale.lastMinute) - 1073) < 0.001);
      assert.equal(scale.lastMinute, DAY + (next ? NEXT_MORNING : 0));
      for (let minute = 360; minute <= scale.lastMinute; minute += 15) {
        assert.equal(snap(scale.minute(scale.y(minute))), minute);
      }
      if (folded && next) {
        assert.equal(scale.visible(60, 120), null);
        assert.deepEqual(scale.visible(DAY + 60, DAY + 120), {start: DAY + 60, end: DAY + 120});
      }
    }
  }
  assert.equal(makeScale(52, {start: 0, end: 24, folded: true}, false, 900).height, 900);
});

test('early hours share real records across columns, including drag, resize, edits, undo and persisted view settings', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://timeline.invalid', pretendToBeVisual: true});
  const {window} = dom;
  let height = 794;
  let measure = () => {};
  class Observer {
    constructor(private update: () => void) {}
    observe(el: HTMLElement) {
      if (!el.matches('[data-timeline-scroll]')) return;
      Object.defineProperty(el, 'clientHeight', {get: () => height});
      measure = this.update;
      measure();
    }
    disconnect() {}
  }
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement,
    localStorage: window.localStorage, requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame, Event: window.Event, StorageEvent: window.StorageEvent,
    ResizeObserver: Observer,
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {act, render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const date = today(), next = addDays(date, 1);
  const key = 'daru.preview.records.v1';
  const late = {...blank(date, '22:00'), title: '마무리', category: '공부'};
  const cutoff = {...blank(next, '03:00'), title: '경계 일정', category: '공부'};
  localStorage.setItem(key, JSON.stringify([late, cutoff]));
  localStorage.setItem(PREFS_KEY, JSON.stringify({hourHeight: 60, panelOpen: false, sound: false, morning: {enabled: false}}));
  const records = () => JSON.parse(localStorage.getItem(key)!) as Item[];
  let ui = render(React.createElement(App));
  const column = (day: string) => ui.container.querySelector<HTMLElement>(`[data-col-date="${day}"]`)!;
  const slot = (h: number) => ui.getByTestId(`slot-${date}-${h}`);
  const top = (h: number) => parseFloat(slot(h).style.top);
  const set = (target: HTMLElement, value: string) => fireEvent.change(target, {target: {value}});
  const undo = () => fireEvent.keyDown(document.body, {key: 'z', code: 'KeyZ', metaKey: true});
  const toggleMorning = () => fireEvent.click(ui.container.querySelector('.tl-morning')!);
  const dialog = () => within(ui.getByRole('dialog'));
  const save = async (title: string) => {
    set(dialog().getByLabelText('제목'), title);
    fireEvent.click(dialog().getByRole('button', {name: /저장$|^완료$/}));
    await waitFor(() => assert.equal(Boolean(ui.queryByRole('dialog')), false));
  };
  const drag = (target: Element, from: number, to: number) => {
    fireEvent.pointerDown(target, {pointerType: 'mouse', button: 0, clientX: 50, clientY: from});
    fireEvent.pointerMove(globalThis.window, {pointerType: 'mouse', clientX: 50, clientY: to});
    fireEvent.pointerUp(globalThis.window, {pointerType: 'mouse', clientX: 50, clientY: to});
  };
  try {
    await waitFor(() => assert.equal((slot(12) as HTMLButtonElement).disabled, false));
    assert.equal(loadPrefs().nextMorningOpen, false);
    assert.equal(column(date).querySelectorAll('.slot-next').length, 0);
    const settings = () => fireEvent.click(ui.getByRole('button', {name: '접을 시간 변경'}));
    const picker = () => within(ui.getByRole('dialog', {name: '접을 시간'}));
    const choose = (hour: number) => fireEvent.click(picker().getByRole('button', {name: hour + '시'}));
    assert.equal(ui.container.querySelector('.timeline select'), null);
    assert.match(ui.getByRole('button', {name:'접을 시간 변경'}).getAttribute('title') || '', /07:00/);
    settings();
    assert.equal(document.activeElement, picker().getByRole('button', {name: '7시'}));
    fireEvent.keyDown(document.activeElement!, {key: 'ArrowLeft'});
    assert.equal(document.activeElement, picker().getByRole('button', {name: '6시'}));
    fireEvent.click(picker().getByText('시작'));
    choose(3);
    assert.equal((picker().getByRole('button', {name: '3시'}) as HTMLButtonElement).disabled, true);
    fireEvent.keyDown(ui.getByRole('dialog'), {key: 'Escape'});
    assert.equal(ui.queryByRole('dialog'), null);
    assert.equal(document.activeElement, ui.getByRole('button', {name: '접을 시간 변경'}));
    assert.equal(loadPrefs().foldStart, 0);
    fireEvent.click(ui.getByLabelText('0시–7시 접기'));
    settings();
    choose(6);
    assert.match(ui.getByRole('button', {name:'접을 시간 변경'}).getAttribute('title') || '', /06:00/);
    assert.equal(loadPrefs().foldEnd, 6);
    assert.equal(top(6), 30);
    undo();
    await waitFor(() => assert.equal(loadPrefs().foldEnd, 7));
    settings();
    fireEvent.click(picker().getByText('시작'));
    choose(2);
    choose(8);
    assert.deepEqual([loadPrefs().foldStart, loadPrefs().foldEnd], [2, 8]);
    undo();
    await waitFor(() => assert.deepEqual([loadPrefs().foldStart, loadPrefs().foldEnd], [0, 7]));
    settings();
    choose(6);
    toggleMorning();
    assert.equal(column(date).querySelectorAll('.slot-next').length, 3);
    assert.equal(column(date).querySelectorAll(`[data-item-id="${cutoff.id}"]`).length, 0);
    undo();
    await waitFor(() => assert.equal(loadPrefs().nextMorningOpen, false));
    toggleMorning();
    cleanup();
    ui = render(React.createElement(App));
    await waitFor(() => assert.equal((slot(24) as HTMLButtonElement).disabled, false));
    assert.equal(top(6), 30);
    assert.equal(column(date).querySelectorAll('.slot-next').length, 3);
    assert.equal(records().length, 2);

    fireEvent.click(slot(25));
    assert.equal((dialog().getByLabelText('날짜') as HTMLInputElement).value, next);
    assert.equal((dialog().getByLabelText('시작') as HTMLInputElement).value, '01:00');
    await save('야간 작업');
    const id = records().find(x => x.title === '야간 작업')!.id;
    const saved = () => records().find(x => x.id === id)!;
    const visible = (day: string) => column(day).querySelector<HTMLElement>(`[data-item-id="${id}"]`)!;
    fireEvent.click(visible(date).querySelector('.ev-check')!);
    await waitFor(() => assert.equal(saved().done, true));
    fireEvent.click(visible(date).querySelector('.ev-body')!);
    await save('야간 작업 수정');
    fireEvent.click(ui.getByLabelText('0시–6시 펼치기'));
    assert.equal(visible(next).querySelector('.ev-title')?.textContent, '야간 작업 수정');
    assert.equal(visible(next).querySelector<HTMLInputElement>('.ev-check')!.checked, true);
    assert.equal(records().length, 3, 'two visible copies refer to one stored item');

    const scroller = ui.container.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    scroller.getBoundingClientRect = () => new window.DOMRect(0, 0, 500, 1800);
    column(date).getBoundingClientRect = () => new window.DOMRect(0, 0, 100, 1620);
    drag(visible(date).querySelector('.ev-body')!, top(25) + 16, top(26) + 16);
    await waitFor(() => assert.equal(saved().time, '02:00'));
    assert.equal(saved().date, next);
    assert.equal(visible(next).style.top, '120px');
    drag(visible(date).querySelector('.ev-grip-bottom')!, top(26) + 59, top(26) + 30);
    await waitFor(() => assert.equal(saved().duration, 30));
    drag(visible(date).querySelector('.ev-body')!, top(26) + 4, top(21) + 4);
    await waitFor(() => assert.equal(saved().date, date));
    assert.equal(saved().time, '21:00');
    drag(visible(date).querySelector('.ev-body')!, top(21) + 4, top(24) + 4);
    await waitFor(() => assert.equal(saved().date, next));
    assert.equal(saved().time, '00:00');
    undo();
    await waitFor(() => assert.equal(saved().time, '21:00'));
    assert.equal(saved().date, date);
    assert.equal(records().length, 3);

    drag(slot(24), top(24) + 15, top(25));
    await waitFor(() => assert.equal((dialog().getByLabelText('시작') as HTMLInputElement).value, '00:15'));
    await save('이른 작업');
    const early = records().find(x => x.title === '이른 작업')!;
    assert.deepEqual([early.date, early.time, early.duration], [next, '00:15', 45]);

    for (const reverse of [false, true]) {
      const from = top(23) + 15, to = top(25) + 30;
      drag(slot(reverse ? 25 : 23), reverse ? to : from, reverse ? from : to);
      assert.equal((dialog().getByLabelText('날짜') as HTMLInputElement).value, date);
      assert.equal((dialog().getByLabelText('시작') as HTMLInputElement).value, '23:15');
      assert.equal((dialog().getByLabelText('종료') as HTMLInputElement).value, '01:30');
      assert.ok(dialog().getByText(/자정을 기준으로/));
      assert.ok(dialog().getByText(/다른 일정과 시간이 겹쳐요/));
      await save('자정 넘기는 작업');
      const parts = () => records().filter(x => x.title === '자정 넘기는 작업');
      assert.deepEqual(parts().map(x => [x.date, x.time, x.duration]), [[date, '23:15', 45], [next, '00:00', 90]]);
      undo();
      await waitFor(() => assert.equal(parts().length, 0));
      assert.ok(records().some(x => x.id === early.id));
    }

    fireEvent.wheel(scroller, {ctrlKey: true, deltaY: 20, clientY: 310});
    assert.ok(loadPrefs().hourHeight < 60);
    fireEvent.wheel(scroller, {ctrlKey: true, deltaY: 400, clientY: 310});
    const drawnHeight = () => parseFloat(ui.container.querySelector<HTMLElement>('.tl-body')!.style.height);
    assert.ok(Math.abs(drawnHeight() - height) < 0.001);
    height = 1100;
    act(measure);
    assert.ok(Math.abs(drawnHeight() - height) < 0.001);
    undo();
    await waitFor(() => assert.equal(loadPrefs().hourHeight, 60));
    assert.equal(drawnHeight(), 1620);
  } finally {
    cleanup();
    dom.window.close();
    Reflect.deleteProperty(globalThis, 'ResizeObserver');
  }
});
