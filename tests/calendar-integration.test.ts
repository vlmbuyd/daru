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
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({panelOpen: false, sound: false}));
  const read = () => JSON.parse(localStorage.getItem(key)!) as Item[];
  const ui = render(React.createElement(App));
  const change = (el: HTMLElement, value: string) => fireEvent.change(el, {target: {value}});
  const mode = (value: string) => change(ui.getByLabelText('보기'), value);
  const cell = () => within(ui.container.querySelector<HTMLElement>(`.m-day[data-date="${date}"]:not([inert])`)!);
  const column = () => within(ui.container.querySelector<HTMLElement>(`[data-col-date="${date}"]`)!);
  const editor = () => within(ui.getByRole('dialog'));
  const save = async () => {
    fireEvent.click(editor().getByRole('button', {name: '저장'}));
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
    assert.equal(editor().getByRole('radio', {name: '일정'}).getAttribute('aria-checked'), 'true');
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
