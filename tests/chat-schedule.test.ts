import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {addDays, blank, categories, longDate, type Item} from '../src/domain';
import {dailyItems} from '../src/daily';
import {emptyProfile} from '../src/profile';

const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://chat-schedule.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement});
const style = document.createElement('style');
style.textContent = readFileSync(new URL('../src/calendarTools.css', import.meta.url), 'utf8');
document.head.append(style);
const React = await import('react');
const {render, fireEvent, cleanup, within} = await import('@testing-library/react');
const {ChatSchedule} = await import('../src/components/CalendarTools');

const date = '2026-12-09';
function mount(items: Item[]) {
  const actions: string[] = [];
  function Harness() {
    const [rows, setRows] = React.useState(items);
    const [day, setDay] = React.useState(date);
    const [week, setWeek] = React.useState(false);
    return React.createElement(ChatSchedule, {
      date: day, week, items: rows, palette: categories, onWeek: setWeek, onDate: setDay,
      onToggle: x => setRows(list => list.map(row => row.id === x.id ? {...row, done: !row.done} : row)),
      onOpen: x => actions.push('edit:' + x.id), onClose: () => actions.push('close'),
      onCreate: d => actions.push('add:' + d), onCalendar: d => actions.push('open:' + d),
    });
  }
  const ui = render(React.createElement(Harness));
  const click = (name: string) => fireEvent.click(ui.getByRole('button', {name}));
  return {ui, click, actions};
}

test('daily meals, sleep and individual routines stay compact, editable and optional alongside full appointments', () => {
  const seeded = dailyItems([], emptyProfile(), [date], date);
  const lunch = seeded.find(x => x.title === '점심 식사')!;
  const extras = ['취침 기록', '저녁밥 먹기', '민지와 점심', '외식', '팀 점심 약속', '정기 회식', '책상 정리', '결산 제출'].map((title, index) =>
    ({...blank(date, '14:00'), title, routine: index >= 2, deadline: index === 7}));
  const social = {...blank(date, '13:00'), title:'점심', category:'개인 약속', routine:true};
  const {ui, click, actions} = mount([...seeded, ...extras, social]);
  const button = (title: string) => ui.getByRole('button', {name: title + ' 수정'});
  const row = (title: string) => button(title).closest('.agenda-item')!;
  try {
    assert.equal(ui.queryByRole('button', {name:'점심 식사 수정'}), null);
    fireEvent.click(ui.getByRole('checkbox', {name:'루틴 포함'}));
    for (const title of ['점심 식사', '취침 기록', '저녁밥 먹기', '책상 정리'])
      assert.ok(row(title).classList.contains('is-routine'), title);
    assert.ok(button('점심 식사').querySelector('.routine-icon-meal'));
    assert.ok(button('취침 기록').querySelector('.routine-icon-sleep'));
    assert.equal(dom.window.getComputedStyle(button('점심 식사')).display, 'flex');
    assert.match(button('점심 식사').querySelector('small')!.textContent!, /^\d\d:\d\d–\d\d:\d\d$/);
    assert.match(button('점심 식사').getAttribute('aria-description')!, /예정/);
    const main = ['민지와 점심', '외식', '팀 점심 약속', '정기 회식', '결산 제출', '점심'];
    for (const title of main) assert.ok(!row(title).classList.contains('is-routine'), title);
    assert.match(button('결산 제출').textContent!, /마감/);
    click('점심 식사 수정');
    assert.deepEqual(actions, ['edit:' + lunch.id]);
    fireEvent.click(ui.getByRole('checkbox', {name: '점심 식사 완료'}));
    assert.ok(row('점심 식사').classList.contains('finished'));
    fireEvent.click(ui.getByRole('checkbox', {name: '루틴 포함'}));
    assert.equal(ui.container.querySelector('.is-routine'), null);
    for (const title of main) assert.ok(button(title));
    fireEvent.click(ui.getByRole('checkbox', {name: '루틴 포함'}));
    assert.equal((ui.getByRole('checkbox', {name: '점심 식사 완료'}) as HTMLInputElement).checked, true);
  } finally { cleanup(); }
});

test('a collapsed calendar retains agenda navigation, adding, week selection, editing and closing', () => {
  const tomorrow = addDays(date, 1);
  const meeting = {...blank(tomorrow, '15:00'), title: '팀 회의'};
  const {ui, actions, click} = mount([...dailyItems([], emptyProfile(), [date], date), meeting]);
  try {
    assert.ok(ui.getByRole('button', {name:'달력 펼치기'}));
    assert.equal(ui.queryByRole('group', {name: '작은 달력'}), null);
    assert.ok(ui.getByText('루틴 외에 잡힌 일정이 없어요.'));
    click('다음 기간');
    click('팀 회의 수정');
    click('주간');
    const day = within(ui.getByRole('region', {name: longDate(tomorrow)}));
    fireEvent.click(day.getByRole('button', {name: longDate(tomorrow) + ' 일정 추가'}));
    fireEvent.click(day.getByRole('button', {name: longDate(tomorrow)}));
    assert.equal(ui.queryByText('루틴 포함'),null);
    assert.equal(ui.queryByRole('button',{name:'달력 펼치기'}),null);
    click('하루');
    click('달력 펼치기');
    assert.ok(ui.getByRole('group', {name: '작은 달력'}));
    fireEvent.keyDown(ui.getByRole('button', {name: '일정 패널 닫기'}), {key: 'Escape'});
    assert.deepEqual(actions, ['edit:' + meeting.id, 'add:' + tomorrow, 'open:' + tomorrow, 'close']);
  } finally { cleanup(); }
});

test('weekly agenda puts remaining commitments first and keeps everyday meals and the month out', () => {
  const items = [
    {...blank(date,'12:00'), title:'점심 식사', routine:true},
    {...blank(date,'13:00'), title:'친구와 점심', routine:true},
    {...blank(date,'17:00'), title:'발표 마감', done:true},
  ];
  const {ui,click} = mount(items);
  try {
    click('주간');
    assert.equal(ui.queryByText('점심 식사'),null);
    assert.equal(ui.queryByText('발표 마감'),null);
    assert.ok(ui.getByText('친구와 점심'));
    assert.equal(ui.container.querySelector('.mini-grid'),null);
    click('완료한 일정도 보기');
    assert.ok(ui.getByText('발표 마감'));
  } finally {cleanup();}
});
