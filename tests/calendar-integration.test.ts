import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {addDays, blank, longDate, mondayOf, monthShift, today, type Item} from '../src/domain';

test('App keeps monthly edits, completion, undo and visibility in sync with the weekly calendar', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://calendar.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  Object.defineProperty(dom.window, 'innerWidth', {value: 1560, configurable: true});
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const key = 'daru.preview.records.v1';
  const date = today();
  const meal = {...blank(date, '18:30'), title: '저녁 식사', category: '생활·식사'};
  const appointment = {...blank(date, '12:00'), kind: 'task', title: '팀 점심 약속', category: '생활·식사'};
  localStorage.setItem(key, JSON.stringify([meal, appointment]));
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({panelOpen: false, sound: false, morning: {enabled: false}}));
  const read = () => JSON.parse(localStorage.getItem(key)!) as Item[];
  const ui = render(React.createElement(App));
  const change = (el: HTMLElement, value: string) => fireEvent.change(el, {target: {value}});
  const mode = (value: string) => change(ui.getByLabelText('보기'), value);
  const cell = () => within(ui.container.querySelector<HTMLElement>(`.m-day[data-date="${date}"]:not([inert])`)!);
  const column = () => within(ui.container.querySelector<HTMLElement>(`[data-col-date="${date}"]`)!);
  const editor = () => within(ui.getByRole('dialog'));
  const save = async () => {
    fireEvent.click(editor().getByRole('button', {name: /^(저장|완료)$/}));
    await waitFor(() => assert.ok(!ui.queryByRole('dialog')));
  };

  try {
    await waitFor(() => assert.equal((ui.getByTestId(`slot-${date}-15`) as HTMLButtonElement).disabled, false));
    mode('month');
    assert.ok(cell().getByRole('button', {name: '팀 점심 약속 수정'}));
    assert.ok(!cell().queryByRole('button', {name: '저녁 식사 수정'}));
    assert.equal(cell().queryByRole('button', {name: /더 보기/}), null, 'hidden routines do not count as overflow');

    fireEvent.click(cell().getByRole('button', {name: `${longDate(date)} 일정 추가`}));
    assert.equal((editor().getByLabelText('날짜') as HTMLInputElement).value, date);
    fireEvent.click(editor().getByRole('button', {name: '더보기'}));
    assert.equal((editor().getByLabelText('기록 방식') as HTMLSelectElement).value, 'event');
    change(editor().getByLabelText('제목'), '자료 검토');
    fireEvent.click(editor().getByRole('button', {name: /시간 정하기/}));
    change(editor().getByLabelText('시작'), '15:00');
    assert.equal((editor().getByLabelText('월간 표시') as HTMLSelectElement).value, 'auto');
    await save();
    const id = read().find(x => x.title === '자료 검토')!.id;
    const saved = () => read().find(x => x.id === id);
    assert.equal(saved()?.date, date);
    assert.equal(saved()?.time, '15:00');
    fireEvent.click(cell().getByRole('checkbox', {name: '자료 검토 완료'}));
    await waitFor(() => assert.equal(saved()?.done, true));
    fireEvent.click(cell().getByRole('button', {name: '자료 검토 수정'}));
    change(editor().getByLabelText('제목'), '발표 자료 검토');
    await save();
    assert.equal(saved()?.title, '발표 자료 검토');
    assert.equal(saved()?.done, true);
    fireEvent.click(cell().getByRole('button', {name: '발표 자료 검토 수정'}));
    fireEvent.click(editor().getByRole('button', {name: '삭제'}));
    await waitFor(() => assert.ok(!ui.queryByRole('dialog')));
    assert.equal(saved(), undefined);
    assert.ok(!cell().queryByRole('button', {name: '발표 자료 검토 수정'}));
    fireEvent.click(ui.getByRole('button', {name: '되돌리기'}));
    await waitFor(() => assert.equal(saved()?.done, true));
    assert.equal((cell().getByRole('checkbox', {name: '발표 자료 검토 완료'}) as HTMLInputElement).checked, true);

    fireEvent.click(cell().getByRole('button', {name: '발표 자료 검토 수정'}));
    change(editor().getByLabelText('월간 표시'), 'hide');
    await save();
    assert.equal(saved()?.monthly, false);
    assert.ok(!cell().queryByRole('button', {name: '발표 자료 검토 수정'}));
    mode('week');
    assert.ok(column().getByRole('button', {name: '저녁 식사 수정'}));
    assert.equal((column().getByRole('checkbox', {name: '발표 자료 검토 완료'}) as HTMLInputElement).checked, true);
    const mini = () => within(ui.getByRole('group', {name: '작은 달력'}));
    const marker = (n: number) => mini().getByRole('button', {name: `${longDate(date)} 선택, 주요 일정 ${n}건`});
    assert.equal(marker(1).getAttribute('aria-pressed'), 'true');
    fireEvent.click(column().getByRole('checkbox', {name: '발표 자료 검토 완료'}));
    await waitFor(() => assert.equal(saved()?.done, false));
    fireEvent.click(column().getByRole('button', {name: '발표 자료 검토 수정'}));
    change(editor().getByLabelText('월간 표시'), 'auto');
    await save();
    assert.equal(saved()?.monthly, undefined);
    assert.ok(marker(2));
    fireEvent.click(column().getByRole('button', {name: '저녁 식사 수정'}));
    change(editor().getByLabelText('월간 표시'), 'show');
    await save();
    assert.ok(marker(3));
    mode('month');
    assert.ok(cell().getByRole('button', {name: '저녁 식사 수정'}));
    assert.equal((cell().getByRole('checkbox', {name: '발표 자료 검토 완료'}) as HTMLInputElement).checked, false);

    mode('week');
    const currentMonth = addDays(mondayOf(date), 3).slice(0, 7);
    const selected = monthShift(currentMonth, 1) + '-15';
    fireEvent.click(mini().getByRole('button', {name: '작은 달력 다음 달'}));
    assert.ok(column().getByRole('button', {name: '발표 자료 검토 수정'}), 'browsing a mini month does not navigate the week');
    fireEvent.click(mini().getByRole('button', {name: `${longDate(selected)} 선택`}));
    await waitFor(() => assert.ok(ui.container.querySelector(`[data-col-date="${selected}"]`)));
    assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'week');
    assert.equal(mini().getByRole('button', {name: `${longDate(selected)} 선택`}).getAttribute('aria-pressed'), 'true');
    assert.equal(read().length, 3, 'visiting other weeks never persists projected plans');
  } finally { cleanup(); dom.window.close(); }
});

test('mini calendar remembers the wide layout and opens temporarily when the timetable becomes narrow', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://mini.invalid', pretendToBeVisual: true});
  const {window} = dom;
  let width = 1050;
  let resizeCalendar = () => {};
  class Observer {
    constructor(private measure: () => void) {}
    observe(target: HTMLElement) {
      if (!target.classList.contains('calendar')) return;
      Object.defineProperty(target, 'clientWidth', {configurable: true, get: () => width});
      resizeCalendar = this.measure;
      this.measure();
    }
    disconnect() {}
  }
  Object.assign(globalThis, {
    window, document: window.document, HTMLElement: window.HTMLElement, localStorage: window.localStorage,
    requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame,
    Event: window.Event, StorageEvent: window.StorageEvent, ResizeObserver: Observer,
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  Object.defineProperty(window, 'innerWidth', {value: 1300});
  const React = await import('react');
  const {render, act, fireEvent, waitFor, cleanup} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const key = 'daru.preview.prefs.v1';
  localStorage.setItem(key, JSON.stringify({panelOpen: false, sound: false, morning: {enabled: false}}));
  const prefs = () => JSON.parse(localStorage.getItem(key)!);
  let ui = render(React.createElement(App));
  const click = (label: string) => fireEvent.click(ui.getByLabelText(label));
  const press = (code: string) => fireEvent.keyDown(document.body, {code, key: code.slice(-1).toLowerCase()});
  const visible = () => !!ui.queryByLabelText('날짜와 주요 일정');
  const resize = (next: number) => act(() => { width = next; resizeCalendar(); });
  const ready = () => waitFor(() => assert.equal((ui.getByTestId(`slot-${today()}-15`) as HTMLButtonElement).disabled, false));
  try {
    await ready();
    assert.equal(visible(), true, 'existing preferences default to a visible calendar');
    click('작은 달력 접기');
    assert.equal(visible(), false);
    const open = ui.getByRole('button', {name: '작은 달력 열기'});
    assert.equal(open.getAttribute('aria-label'), '작은 달력 열기');
    assert.equal(open.title, '작은 달력 열기');
    assert.ok(open.querySelector('svg'));
    assert.equal(open.textContent?.trim(), '');
    assert.equal(prefs().miniOpen, false);
    assert.equal(prefs().panelOpen, false);
    cleanup();
    ui = render(React.createElement(App));
    await ready();
    assert.equal(visible(), false, 'a restart restores the collapsed state');
    press('KeyW');
    assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'week');
    assert.equal(visible(), false);
    click('작은 달력 열기');
    assert.equal(prefs().miniOpen, true);
    fireEvent.pointerDown(ui.container.querySelector('.timeline')!);
    assert.equal(visible(), true, 'a click in the timetable keeps the docked calendar open');

    press('KeyL');
    assert.equal(prefs().panelOpen, true);
    resize(855);
    assert.equal(visible(), false, 'the task panel can shrink the calendar without resizing the window');
    click('작은 달력 열기');
    assert.ok(ui.getByLabelText('날짜와 주요 일정').classList.contains('mini-overlay'));
    click('작은 달력 닫기');
    assert.equal(visible(), false);
    assert.equal(prefs().miniOpen, true, 'overlay dismissal does not change the wide layout');
    click('작은 달력 열기');
    fireEvent.keyDown(ui.getByLabelText('작은 달력 닫기'), {key: 'Escape'});
    assert.equal(visible(), false);
    click('작은 달력 열기');
    fireEvent.pointerDown(ui.container.querySelector('.timeline')!);
    assert.equal(visible(), false);
    click('작은 달력 열기');
    click(`${longDate(today())} 선택`);
    assert.equal(visible(), false, 'choosing a day dismisses the overlay');
    press('KeyL');
    resize(856);
    assert.equal(visible(), true);
    click('작은 달력 접기');
    resize(700);
    click('작은 달력 열기');
    resize(1050);
    assert.equal(visible(), false, 'opening an overlay never changes a collapsed wide preference');
    press('KeyX');
    const calendar = ui.container.querySelector('.calendar')!;
    const firstDate = () => calendar.querySelector<HTMLElement>('[data-col-date]')?.dataset.colDate;
    assert.equal(firstDate(), today());
    fireEvent.wheel(calendar, {deltaX: 60, deltaY: 0});
    await waitFor(() => assert.equal(firstDate(), addDays(today(), 1)), {timeout: 2000});
    assert.equal(prefs().miniOpen, false);
    assert.equal(prefs().panelOpen, false);
  } finally {
    cleanup();
    Reflect.deleteProperty(globalThis, 'ResizeObserver');
    window.close();
  }
});
