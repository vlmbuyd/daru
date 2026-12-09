import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {blank, monthDates, shiftAnchor, type Item} from '../src/domain';
import {SWIPE_QUIET} from '../src/swipe';

test('month rows follow the trackpad, settle by week, and keep paging and calendar controls independent', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://month.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement});
  const React = await import('react');
  const {render, fireEvent, waitFor, within, cleanup} = await import('@testing-library/react');
  const {MonthView} = await import('../src/components/MonthView');
  const {useSwipe} = await import('../src/swipe');
  const base = '2026-12-09', rows = Array.from({length: 5}, (_, i) => ({...blank(base, '10:00'), title: '회의 ' + i}));
  const created: string[] = [], opened: string[] = [], days: string[] = [];
  function Calendar() {
    const [anchor, setAnchor] = React.useState(base);
    const [items, setItems] = React.useState<Item[]>(rows);
    const area = React.useRef<HTMLDivElement>(null);
    useSwipe({area, continuous: false, enabled: true, shift: 0, stride: 1, unit: () => 200,
      onShift: () => {}, onCommit: n => setAnchor(a => shiftAnchor('month', a, n))});
    return React.createElement('div', {className: 'calendar', ref: area, 'data-anchor': anchor},
      React.createElement('button', {onClick: () => setAnchor(base)}, '오늘'),
      React.createElement('button', {onClick: () => setAnchor(a => shiftAnchor('month', a, -1))}, '이전 달'),
      React.createElement(MonthView, {
        month: anchor.slice(0, 7), anchor, items, palette: {}, onMonthChange: setAnchor,
        onOpen: x => opened.push(x.id), onAgenda: date => days.push(date), onCreate: date => created.push(date),
        onToggleDone: item => setItems(xs => xs.map(x => x.id === item.id ? {...x, done: !x.done} : x)),
      }));
  }
  const ui = render(React.createElement(Calendar));
  const root = ui.container.querySelector<HTMLElement>('.calendar')!;
  const grid = ui.container.querySelector<HTMLElement>('.m-grid')!;
  const visible = () => [...grid.querySelectorAll<HTMLElement>('.m-day:not([inert])')].map(x => x.dataset.date);
  const cell = () => grid.querySelector<HTMLElement>(`[data-date="${base}"]`)!;
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const anchored = (date: string) => waitFor(() => assert.equal(root.dataset.anchor, date), {timeout: 1500});
  try {
    assert.deepEqual(visible(), monthDates('2026-12'));
    fireEvent.click(cell());
    fireEvent.click(within(cell()).getByRole('button', {name: /일정 추가/}));
    fireEvent.click(within(cell()).getByRole('button', {name: /하루 보기/}));
    assert.deepEqual(created, [base, base]);
    assert.deepEqual(days, [base]);
    fireEvent.click(within(cell()).getByRole('button', {name: '회의 1 수정'}));
    assert.deepEqual(opened, [rows[1].id]);
    fireEvent.click(within(cell()).getByRole('checkbox', {name: '회의 0 완료'}));
    fireEvent.click(within(cell()).getByRole('button', {name: /더 보기/}));
    const list = within(ui.getByRole('dialog'));
    const done = list.getByRole('checkbox', {name: '회의 0 완료'}) as HTMLInputElement;
    assert.equal(done.checked, true);
    fireEvent.click(done);
    assert.equal(done.checked, false);
    fireEvent.wheel(done, {deltaY: -300});
    fireEvent.click(list.getByRole('button', {name: '회의 4 수정'}));
    assert.equal(ui.queryByRole('dialog'), null);
    assert.deepEqual(opened, [rows[1].id, rows[4].id]);
    assert.deepEqual(visible(), monthDates('2026-12'));

    fireEvent.wheel(grid, {deltaY: -250, ctrlKey: true});
    assert.deepEqual(visible(), monthDates('2026-12'));
    // jsdom has no layout. The monthly view uses a 100 px fallback per week.
    fireEvent.wheel(root, {deltaX: 2, deltaY: -43});
    assert.equal(grid.style.getPropertyValue('--swipe-y'), '43px');
    await anchored('2026-12-12');
    assert.equal(visible()[0], '2026-11-22');
    assert.equal(grid.style.getPropertyValue('--swipe-y'), '0px');
    fireEvent.wheel(grid, {deltaY: -305});
    await anchored('2026-11-21');
    assert.deepEqual(visible(), monthDates('2026-11'));
    fireEvent.wheel(grid, {deltaY: 110});
    fireEvent.wheel(grid, {deltaX: 310, deltaY: -110});
    await pause(SWIPE_QUIET + 340);
    assert.equal(root.dataset.anchor, '2026-11-21', 'direction reversal cancels, sideways drift does not change months');
    fireEvent.wheel(grid, {deltaX: 150, deltaY: 3});
    await anchored('2026-12-01');
    assert.deepEqual(visible(), monthDates('2026-12'));
    fireEvent.wheel(grid, {deltaY: 430});
    await anchored('2027-01-16');
    assert.equal(visible()[0], '2026-12-27');
    fireEvent.click(ui.getByRole('button', {name: '오늘'}));
    assert.deepEqual(visible(), monthDates('2026-12'));
    fireEvent.wheel(grid, {deltaY: 250});
    fireEvent.click(ui.getByRole('button', {name: '이전 달'}));
    await pause(SWIPE_QUIET + 360);
    assert.deepEqual(visible(), monthDates('2026-11'), 'month navigation cancels outstanding momentum');
  } finally { cleanup(); dom.window.close(); }
});
