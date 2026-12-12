import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {blank, validate, type Item} from '../src/domain';
import {morningDue} from '../src/useMorning';
import {emptyProfile} from '../src/profile';
import {askAboutDeadlines, deadlineAnswer, pendingDeadline} from '../src/deadlineChat';
import {allChatEntries} from '../src/chatStore';
import {reminder} from '../src/reminders';

const dom = new JSDOM('<body></body>', {url: 'https://brief.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
  localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
  cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
});
document.hasFocus = () => true;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = await import('react');
const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
const {App} = await import('../src/App');
const day = '2026-12-09', yesterday = '2026-12-08';
const now = Date.parse(day + 'T08:10:00+09:00');
const recordKey = 'daru.preview.records.v1';
const read = (): Item[] => JSON.parse(localStorage.getItem(recordKey)!);
function setup(items: Item[], enabled: boolean) {
  localStorage.clear();
  localStorage.setItem(recordKey, JSON.stringify(items));
  localStorage.setItem('daru.preview.profile.v1', JSON.stringify({...emptyProfile(), name: '하루', routines: [], learnedAt: day}));
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({panelOpen: false, sound: false, morning: {enabled}}));
  localStorage.setItem('daru.agent.greeted', day);
}

test('first visit and scheduled openings respect local time, off, catch-up and one per day', () => {
  const prefs = {mode: 'first' as const, time: '08:20', enabled: true};
  assert.equal(morningDue(prefs, day, 299, null), false);
  assert.equal(morningDue(prefs, day, 300, yesterday), true);
  assert.equal(morningDue(prefs, day, 610, day), false);
  assert.equal(morningDue({...prefs, enabled: false}, day, 610, null), false);
  for (const m of [499, 500, 841]) assert.equal(morningDue({...prefs, mode: 'time'}, day, m, null), m >= 500);
});

test('briefing selects work then opens the shared calendar beside chat without a second modal', async t => {
  t.mock.timers.enable({apis: ['Date'], now});
  const items = [{...blank(yesterday), title: '사진 정리', category: '공부'}, {...blank(day, '10:00'), title: '팀 회의', category: '공부'}];
  setup(items, true);
  const ui = render(React.createElement(App));
  try {
    const modal = within(await ui.findByRole('dialog', {name: /좋은 아침/}));
    fireEvent.click(modal.getByLabelText('사진 정리 오늘 배치'));
    fireEvent.click(modal.getByRole('button', {name: '오늘 할 일 정리하기'}));
    // Keep pending assertions scalar: inspecting a live React DOM tree can exhaust Node's error formatter.
    await waitFor(() => assert.equal(ui.queryByRole('dialog') === null, true));
    const planner = within(ui.getByRole('region', {name:'함께 보는 시간표'}));
    assert.equal(read().find(x=>x.id===items[0].id)?.date, day);
    assert.equal(read().find(x=>x.id===items[1].id)?.time, '10:00');
    assert.ok(document.querySelector('.chat-plan .tl-scroll'));
    const entry = planner.getByRole('textbox', {name:'할 일 담기'}) as HTMLInputElement;
    fireEvent.change(entry, {target:{value:'서점 들르기 30분'}});
    fireEvent.keyDown(entry, {key:'Enter'});
    await waitFor(()=>assert.equal(read().find(x=>x.title==='서점 들르기')?.duration,30));
    assert.equal(entry.value,'');
    assert.equal(planner.queryByLabelText('서점 들르기 시작 시각'),null);
    fireEvent.click(planner.getByRole('button',{name:'주간'}));
    assert.equal(document.querySelectorAll('.chat-plan .tl-head .tl-day').length,7);
    assert.ok(document.querySelector('.chat-workspace .agent-page'));
    fireEvent.click(planner.getByRole('button',{name:'하루'}));
    assert.equal(document.querySelectorAll('.chat-plan .tl-head .tl-day').length,1);
    // Undo affects the last persisted entry; it does not revert the selected day's other work.
    entry.blur();fireEvent.keyDown(document.body,{key:'z',code:'KeyZ',ctrlKey:true});
    await waitFor(()=>assert.equal(read().length,2));
    assert.equal(read()[0].date,day);
    cleanup();
    const again=render(React.createElement(App));await again.findByLabelText('보기');fireEvent.focus(window);
    assert.equal(again.queryByRole('dialog'),null);
  } finally {cleanup();}
});

function pair() {
  return [
    {...blank(yesterday), title: '소식지 편집', done: true, category: '공부'},
    {...blank(day, '11:00'), title: '소식지 업로드', deadline: true, dueTime: '16:00', category: '공부'},
  ];
}

test('Daru asks once about related work and rejects stale evidence or a changed deadline', () => {
  const items = pair();
  setup(items, false);
  const q = askAboutDeadlines(items, day)!;
  assert.ok(q);
  assert.match(q.text, /오후 4시/);
  assert.match(reminder(items, day, 490)!.text, /오후 4시/);
  assert.equal(askAboutDeadlines(items, day), undefined);
  assert.equal(pendingDeadline(q, items, day), items[1]);
  assert.equal(pendingDeadline(q, items, '2026-12-10'), undefined);
  assert.equal(pendingDeadline(q, [items[1]], day), undefined);
  assert.equal(pendingDeadline(q, [{...items[0], updatedAt: 'changed'}, items[1]], day), undefined);
  assert.equal(pendingDeadline(q, [items[0], {...items[1], done: true}], day), undefined);
  assert.equal(deadlineAnswer('네, 세 편 모두 완료했어요.'), 'done');
  assert.equal(deadlineAnswer('아직 한 편 남았어요'), undefined);
  validate([{...items[1], dueTime: '24:00'}]);
  assert.throws(() => validate([{...items[1], dueTime: '24:01'}]));
});

for (const answer of ['아직 남겨 두기', '네']) test('chat asks before marking a deadline and accepts ' + answer, async t => {
  t.mock.timers.enable({apis: ['Date'], now});
  const items = pair();
  setup(items, false);
  const ui = render(React.createElement(App));
  try {
    await ui.findByLabelText('보기');
    fireEvent.click(within(document.querySelector('.rail')!).getByRole('button', {name: '플롭'}));
    const confirm = await ui.findByRole('group', {name: '소식지 업로드 완료 확인'});
    assert.equal(read()[1].done, false);
    if (answer === '네') {
      fireEvent.change(document.querySelector('.agent-form textarea')!, {target: {value: answer}});
      fireEvent.click(ui.getByRole('button', {name: '보내기'}));
    } else fireEvent.click(within(confirm).getByText(answer));
    await waitFor(() => assert.equal(allChatEntries().find(e => e.check)?.check?.answer, answer === '네' ? 'done' : 'keep'));
    assert.equal(read()[1].done, answer === '네');
    assert.equal(allChatEntries().filter(e => e.check).length, 1);
    assert.equal(askAboutDeadlines(read(), day), undefined);
  } finally { cleanup(); }
});

test('manual planning reopens with briefing off, brings notes and backlog, and preserves fixed deadlines', async t => {
  t.mock.timers.enable({apis:['Date'],now});
  const old={...blank('2026-11-01'),title:'오래 남은 일',category:'프로젝트'};
  const note={...blank(''),title:'떠오른 아이디어',kind:'note' as const};
  const due={...blank('2026-12-15'),title:'지원 마감',category:'취업',deadline:true,dueTime:'18:00'};
  setup([old,note,due],false);
  const ui=render(React.createElement(App));
  try {
    fireEvent.click(await ui.findByRole('button',{name:'오늘 계획'}));
    const planner=within(await ui.findByRole('region',{name:'함께 보는 시간표'}));
    assert.equal(ui.queryByRole('dialog'),null);
    fireEvent.click(planner.getByText('미뤄 둔 일과 메모'));
    fireEvent.click(planner.getByRole('button',{name:'오래 남은 일 이날 할 일에 추가'}));
    await waitFor(()=>assert.equal(read()[0].date,day));
    fireEvent.click(planner.getByRole('button',{name:'떠오른 아이디어 이날 할 일에 추가'}));
    await waitFor(()=>assert.equal(read()[1].kind,'task'));
    assert.equal(read().length,3);assert.deepEqual(read()[2],due);
    assert.equal(planner.queryByRole('button',{name:'지원 마감 이날 할 일에 추가'}),null);
    fireEvent.click(planner.getByRole('button',{name:'시간표에서 크게 보기'}));
    fireEvent.click(ui.getByRole('button',{name:'오늘 계획'}));
    assert.ok(await ui.findByRole('region',{name:'함께 보는 시간표'}));
  } finally {cleanup();}
});
