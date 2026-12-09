import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {blank, BIRTHDAY_PINK, colorOf, categories} from '../src/domain';
import {birthdayItem} from '../src/birthdays';
import {emptyProfile} from '../src/profile';
import {loadPrefs, PREFS_KEY} from '../src/prefs';
import {briefTiming} from '../src/components/ChatBrief';

const day = '2026-12-09';
test('countdowns respect the separate deadline, a running meeting and untimed days', () => {
  const task = {...blank(day,'09:00'), title:'원고 제출', deadline:true, dueTime:'15:05'};
  assert.deepEqual(briefTiming(task,day,13*60), {label:'오늘 15:05까지', status:'2시간 5분 남음'});
  assert.equal(briefTiming(task,day,15*60+5).status,'지금 마감');
  assert.equal(briefTiming(task,day,15*60+6).status,'1분 지남');
  assert.equal(briefTiming({...task,dueTime:'',time:''},day,11*60).label,'오늘까지');
  assert.equal(briefTiming({...task,deadline:false},day,9*60+3).status,'진행 중');
  assert.equal(briefTiming({...task,date:'2026-12-11'},day,660).status,'2일 뒤');
});

test('birthday style applies only to birthday records, preserving personal overrides', () => {
  const birthday = birthdayItem('하루','생일',day,[]);
  assert.equal(colorOf(birthday), BIRTHDAY_PINK);
  assert.equal(colorOf({...birthday, color:'#aabbcc'}), '#aabbcc');
  assert.equal(colorOf({...birthday,title:'하루 생일 선물 사기'}), categories['개인 약속']);
  assert.equal(colorOf({...birthday,time:'15:00'}), categories['개인 약속']);
});

test('chat shows actionable cards, reuses the full settings and restores the previous agenda and draft', async t => {
  const dom = new JSDOM('<body></body>', {url:'https://workspace.invalid', pretendToBeVisual:true});
  Object.assign(globalThis, {window:dom.window, document:dom.window.document, HTMLElement:dom.window.HTMLElement,
    localStorage:dom.window.localStorage, Event:dom.window.Event, StorageEvent:dom.window.StorageEvent,
    requestAnimationFrame:dom.window.requestAnimationFrame, cancelAnimationFrame:dom.window.cancelAnimationFrame});
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T12:00:00+09:00')});
  const React = await import('react');
  const {render, fireEvent, waitFor, within, cleanup} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const dataKey='daru.preview.records.v1', profileKey='daru.preview.profile.v1';
  const birthday = birthdayItem('나래','생신','2023-12-09',[]);
  const due = {...blank(day,'09:00'), title:'제안서 제출', deadline:true, dueTime:'16:00'};
  const tasks = [birthday, due, {...blank(day),title:'도서관 책 반납'}, {...blank(day,'12:00'),title:'점심 식사',routine:true}];
  const p = emptyProfile();
  localStorage.setItem(dataKey,JSON.stringify(tasks));
  localStorage.setItem(PREFS_KEY,JSON.stringify({sound:false,panelOpen:false,morning:{enabled:false}}));
  localStorage.setItem(profileKey,JSON.stringify({...p, name:'예안',learnedAt:day,routines:p.routines.filter(r=>r.id==='week-ahead')}));
  const ui = render(React.createElement(App));
  const go = (name:string) => fireEvent.click(within(ui.getByRole('navigation',{name:'주요 메뉴'})).getByRole('button',{name}));
  const button = (name:string) => ui.getByRole('button',{name});
  try {
    await waitFor(()=>assert.ok(ui.container.querySelector('.tl-lane-card .object-cake')));
    fireEvent.change(ui.getByLabelText('보기'),{target:{value:'month'}});
    await waitFor(()=>assert.ok(ui.container.querySelector('.m-entry .object-cake')));
    const monthRow=ui.container.querySelector<HTMLElement>('.m-entry:has(.object-cake)')!;
    assert.equal(monthRow.style.getPropertyValue('--c-bd'),BIRTHDAY_PINK);
    go('다루');
    const cards=within(ui.getByLabelText('마감과 다음 일정'));
    assert.ok(cards.getByText('4시간 남음'));
    assert.ok(cards.getByText('도서관 책 반납'));
    fireEvent.click(ui.getByLabelText('도서관 책 반납 카드에서 완료'));
    await waitFor(() => assert.equal(cards.queryByText('도서관 책 반납'), null));
    assert.equal(ui.queryByLabelText('도서관 책 반납 카드에서 완료'), null);
    assert.equal(JSON.parse(localStorage.getItem(dataKey)!)[2].done,true);
    assert.equal(cards.queryByText('점심 식사'),null);
    assert.ok(cards.getByText('나래 생신'));
    assert.equal(cards.queryByRole('checkbox',{name:/생신/}),null);
    fireEvent.click(button('일정 패널 열기'));
    const schedule = ui.getByLabelText('채팅 일정 패널');
    assert.ok(schedule.querySelector('.object-cake'));
    assert.equal(within(schedule).queryByRole('group',{name:'작은 달력'}), null);
    fireEvent.click(within(schedule).getByRole('button',{name:'다음 기간'}));
    const input=ui.getByLabelText('다루에게 말하기') as HTMLTextAreaElement;
    fireEvent.change(input,{target:{value:'이어서 쓸 내용'}});
    fireEvent.click(button('다루 설정'));
    assert.ok(schedule.hidden);
    const pane=within(ui.getByRole('complementary',{name:'다루 설정'}));
    const field = pane.getByLabelText('사용자 지정 지침');
    await waitFor(()=>assert.equal(field.hasAttribute('disabled'),false));
    fireEvent.change(field,{target:{value:'목록으로 알려 줘'}});
    fireEvent.click(pane.getByRole('button',{name:'지침 저장'}));
    await waitFor(()=>assert.equal(JSON.parse(localStorage.getItem(profileKey)!).replyGuidance?.text,'목록으로 알려 줘'));
    fireEvent.click(pane.getByRole('switch',{name:'하루 브리핑 창 자동으로 열기'}));
    assert.equal(loadPrefs().morning.enabled,true);
    fireEvent.click(await pane.findByRole('switch',{name:'이번 주 일정과 마감 채팅 알림'}));
    await waitFor(()=>assert.equal(JSON.parse(localStorage.getItem(profileKey)!).routines[0].on,false));
    fireEvent.keyDown(field,{key:'Escape'});
    assert.equal(schedule.hidden,false);
    assert.ok(within(schedule).getByRole('button',{name:'달력 펼치기'}));
    assert.match(schedule.textContent!,/12월 10일/);
    assert.equal(input.value,'이어서 쓸 내용');
    // The schedule and the reminder cards share the left column.
    fireEvent.click(ui.getAllByRole('button',{name:'일정 패널 닫기'})[0]);
    fireEvent.click(within(ui.getByLabelText('마감과 다음 일정')).getByRole('checkbox',{name:'제안서 제출 마감 완료'}));
    await waitFor(()=>assert.ok(JSON.parse(localStorage.getItem(dataKey)!)[1].done));
    assert.deepEqual(JSON.parse(localStorage.getItem(dataKey)!)[0],birthday);
    go('설정');
    fireEvent.click(ui.getByRole('tab',{name:'다루'}));
    await waitFor(()=>assert.equal((ui.getByLabelText('사용자 지정 지침') as HTMLTextAreaElement).value,'목록으로 알려 줘'));
    assert.equal(ui.getByRole('switch',{name:'하루 브리핑 창 자동으로 열기'}).getAttribute('aria-checked'),'true');
    assert.equal(ui.getByRole('switch',{name:'이번 주 일정과 마감 채팅 알림'}).getAttribute('aria-checked'),'false');
  } finally {cleanup();dom.window.close();}
});
