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

test('morning preview waits for consent, handles conflicts, saves sleep and work together and undoes as one', async t => {
  t.mock.timers.enable({apis: ['Date'], now});
  const items = [
    {...blank(yesterday), title: '사진 정리', category: '공부'},
    {...blank(day, '10:00'), title: '팀 회의', category: '공부'},
  ];
  setup(items, true);
  const ui = render(React.createElement(App));
  try {
    const modal = within(await ui.findByRole('dialog', {name: /좋은 아침/}));
    const click = (name: string) => fireEvent.click(modal.getByRole('button', {name}));
    const change = (label: string, value: string) => fireEvent.change(modal.getByLabelText(label), {target: {value}});
    fireEvent.click(modal.getByLabelText('사진 정리 오늘 배치'));
    click('오늘 할 일 정리하기');
    // One bar for last night: the usual 00:00 – 07:30 is filled in, drag the bed end to 00:30.
    assert.equal(modal.getByLabelText('취침').getAttribute('aria-valuetext'), '00:00');
    assert.equal(modal.getByLabelText('기상').getAttribute('aria-valuetext'), '07:30');
    change('취침', String(6 * 60 + 30));
    assert.ok(modal.getByText(/00:30 → 07:30/));
    // One line, Enter: it is sorted into a category and waits in the tray.
    const entry = modal.getByLabelText('할 일 담기') as HTMLInputElement;
    fireEvent.change(entry, {target: {value: '서점 들르기 30분'}});
    fireEvent.keyDown(entry, {key: 'Enter'});
    assert.equal(entry.value, '');
    assert.ok(modal.getByRole('status'));
    // Drag the card onto the day: the grid starts at 08:00, 56px an hour.
    const grid = document.querySelector<HTMLElement>('.pl-grid')!;
    grid.getBoundingClientRect = () => new window.DOMRect(0, 0, 300, 16 * 56);
    const card = modal.getByText('서점 들르기').closest('li')!;
    fireEvent.pointerDown(card, {button: 0, clientX: 400, clientY: 10});
    fireEvent.pointerMove(window, {clientX: 50, clientY: 5 * 56});
    fireEvent.pointerUp(window, {clientX: 50, clientY: 5 * 56});
    assert.equal((modal.getByLabelText('서점 들르기 시작 시각') as HTMLInputElement).value, '13:00');
    click('빈 시간에 자동 배치');
    assert.equal((modal.getByLabelText('사진 정리 시작 시각') as HTMLInputElement).value, '08:15');
    change('서점 들르기 시작 시각', '10:15');
    assert.ok(modal.getByRole('alert'));
    assert.ok(modal.getByRole('button', {name: '시간표에 저장'}).hasAttribute('disabled'));
    assert.deepEqual(read(), items);
    change('서점 들르기 시작 시각', '11:15');
    click('시간표에 저장');
    await waitFor(() => assert.ok(!ui.queryByRole('dialog')));
    assert.equal(read().find(x => x.id === items[0].id)?.date, day);
    assert.equal(read().find(x => x.id === items[0].id)?.time, '08:15');
    assert.equal(read().find(x => x.title === '서점 들르기')?.time, '11:15');
    assert.equal(read().find(x => x.title === '취침')?.duration, 420);
    fireEvent.keyDown(document.body, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() => assert.deepEqual(read(), items));
    cleanup();
    const again = render(React.createElement(App));
    await again.findByLabelText('보기');
    fireEvent.focus(window);
    assert.ok(!again.queryByRole('dialog'));
  } finally { cleanup(); }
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
    fireEvent.click(within(document.querySelector('.rail')!).getByRole('button', {name: '다루'}));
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

test('오늘 계획 can reopen with automatic briefing disabled and can bring old tasks and undated notes into today', async t => {
  t.mock.timers.enable({apis:['Date'],now});
  const old={...blank('2026-11-01'),title:'오래 남은 일',category:'프로젝트'};
  const note={...blank(''),title:'떠오른 아이디어',kind:'note' as const};
  setup([old,note],false);
  const ui=render(React.createElement(App));
  try {
    fireEvent.click(await ui.findByRole('button',{name:'오늘 계획'}));
    const modal=within(await ui.findByRole('dialog',{name:'오늘 무엇을 할까요?'}));
    fireEvent.click(modal.getByRole('button',{name:'브리핑 시각'}));
    assert.ok(modal.getByRole('switch',{name:'하루 브리핑 창 자동으로 열기'}));
    fireEvent.click(modal.getByRole('button',{name:'오래 남은 일 오늘에 담기'}));
    fireEvent.click(modal.getByRole('button',{name:'떠오른 아이디어 오늘에 담기'}));
    fireEvent.click(modal.getByRole('button',{name:'시간표에 저장'}));
    await waitFor(()=>assert.ok(!ui.queryByRole('dialog')));
    assert.equal(read().length,2);
    assert.ok(read().every(x=>x.date===day && x.kind==='task'));
    fireEvent.click(ui.getByRole('button',{name:'오늘 계획'}));
    assert.ok(await ui.findByRole('dialog',{name:'오늘 무엇을 할까요?'}));
  } finally {cleanup();}
});
