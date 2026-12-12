import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {blank, categories, type Item} from '../src/domain';
import {periodOf, retrospective, shiftReview} from '../src/insights';

const now = '2026-12-09';
const item = (title:string, extra:Partial<Item> = {}):Item => ({...blank(now), title, done:true, category:'공부', ...extra});

test('review counts completed items without estimating time and keeps manual study on its own date', () => {
  const items = [
    item('지원서 제출', {deadline:true, category:'취업'}),
    item('독해', {time:'10:00', duration:45}),
    item('독해', {date:'2026-12-15', done:false, studyLog:{[now]:30, '2026-12-08':20, '2026-12-10':40}}),
    item('친구와 점심', {kind:'event', category:'개인 약속'}),
    item('팀 회의', {kind:'event', category:'회의', routine:true}),
    item('새해 계획', {done:false}), item('일기', {kind:'note'}), item('서연 생일', {kind:'event'}),
    item('양치', {routine:true}), item('점심'), item('취침'), item('내일 할 일', {date:'2026-12-10'}),
  ];
  const result = retrospective(items, periodOf('week', now, now).dates, now);
  assert.equal(result.completed, 4);
  assert.equal(result.completedDays, 1);
  assert.equal(result.logged, 50);
  // What took the most time and kept coming back leads, not a one-off deadline.
  assert.equal(result.highlights[0].title, '독해');
  assert.equal(result.highlights.find(x => x.title === '지원서 제출')!.timed, 0);
  assert.deepEqual(new Set(result.highlights.map(x => x.title)), new Set(['지원서 제출', '독해', '친구와 점심', '팀 회의']));
  const reading = result.highlights.find(x => x.title === '독해')!;
  assert.deepEqual([reading.done, reading.timed, reading.logged, reading.days.size], [1,45,50,2]);
  assert.equal(retrospective(items, ['2026-12-08'], now).completed, 0);
});

test('date stepping and comparisons preserve the calendar day, clamp short months and handle leap years', () => {
  assert.deepEqual(periodOf('day', '2027-01-01', '2027-01-01').prev, ['2026-12-31']);
  assert.equal(periodOf('year', '2028-03-01', '2028-03-01').prev.at(-1), '2027-03-01');
  assert.equal(periodOf('month', now, now).prev.at(-1), '2026-11-09');
  assert.equal(periodOf('month', '2026-11-09', now).prev.at(-1), '2026-10-31');
  assert.equal(shiftReview('day', now, 1, now), now);
  assert.equal(shiftReview('week', now, -1, now), '2026-12-02');
  assert.equal(shiftReview('year', '2028-02-29', -1, '2029-01-01'), '2027-02-28');
  assert.equal(shiftReview('month', '2026-03-31', -1, now), '2026-02-28');
});

test('historical untimed years show actual topics and category counts, with day navigation and period comparison', async t => {
  t.mock.timers.enable({apis:['Date'], now:Date.parse(now + 'T13:00:00+09:00')});
  const dom = new JSDOM('<body></body>', {url:'https://retro.invalid', pretendToBeVisual:true});
  Object.assign(globalThis, {
    window:dom.window, document:dom.window.document, HTMLElement:dom.window.HTMLElement, localStorage:dom.window.localStorage,
    Event:dom.window.Event, StorageEvent:dom.window.StorageEvent, requestAnimationFrame:dom.window.requestAnimationFrame,
    cancelAnimationFrame:dom.window.cancelAnimationFrame,
  });
  const React = await import('react');
  const {render, fireEvent, cleanup, within} = await import('@testing-library/react');
  const {StatsView} = await import('../src/components/StatsView');
  t.after(() => { cleanup(); dom.window.close(); });
  const items = [
    item('독서', {done:false, studyLog:{[now]:35}}),
    item('내일 일정', {date:'2026-12-10'}),
    item('앱 출시', {date:'2025-08-05', category:'프로젝트', deadline:true}),
    item('사이트 개편', {date:'2025-04-17', category:'프로젝트'}),
    item('사이트 개편', {date:'2025-04-19', category:'프로젝트'}),
    item('팀 회의', {date:'2025-08-05', category:'회의'}),
    item('초안 작성', {date:'2024-06-07', category:'프로젝트'}),
  ];
  const ui = render(React.createElement(StatsView, {items, palette:categories, categoryLabels:{프로젝트:'개발'}}));
  const review = () => ui.getByRole('region', {name:'활동 회고'});
  const click = (name:string) => fireEvent.click(ui.getByRole('button', {name}));
  const date = () => (ui.getByLabelText('기준 날짜') as HTMLInputElement).value;
  assert.match(review().textContent!, /직접 기록 35분/);
  assert.doesNotMatch(review().textContent!, /내일 일정/);
  assert.equal(ui.container.querySelectorAll('details.st-detail:not([open])').length, 1);
  click('년');
  click('이전 기간');
  assert.equal(date(), '2025-12-09');
  assert.match(review().querySelector('.rv-copy')!.textContent!, /사이트 개편.*여러 날.*앱 출시.*팀 회의/);
  assert.match(within(review()).getByRole('region', {name:'분류별 완료 건수'}).textContent!, /개발3건\+2건/);
  assert.equal(ui.queryByRole('region', {name:'이전 기간과 비교'}),null);
  assert.doesNotMatch(review().textContent!, /집중 시간|0분/);
  fireEvent.click(within(review()).getAllByRole('button', {name:'8월 5일'})[0]);
  assert.equal(date(), '2025-08-05');
  assert.equal(ui.getByRole('button', {name:'일'}).getAttribute('aria-pressed'), 'true');
  click('이전 기간');
  assert.equal(date(), '2025-08-04');
  click('다음 기간');
  assert.equal(ui.queryByText('공부 시간 입력'),null);
  click('월');
  const pick = (label:string) => fireEvent.click(within(ui.getByRole('region',{name:'기간 선택'})).getByRole('button',{name:label}));
  pick('7월');
  // One period at a time; the change from the period before is part of the review itself.
  assert.equal(ui.queryByRole('button',{name:'기간 비교'}),null);
  assert.equal(within(ui.getByRole('region',{name:'기간 선택'})).getByRole('button',{name:'7월'}).getAttribute('aria-pressed'),'true');
  assert.equal(ui.queryByRole('region',{name:'이전 기간과 비교'}),null);
  click('일');
  click('오늘');
  assert.equal(date(), now);
  assert.ok((ui.getByRole('button', {name:'다음 기간'}) as HTMLButtonElement).disabled);
  fireEvent.change(ui.getByLabelText('기준 날짜'), {target:{value:'2025-04-19'}});
  assert.match(review().textContent!, /사이트 개편/);
});
