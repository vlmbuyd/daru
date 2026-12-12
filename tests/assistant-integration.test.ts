import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {blank, today} from '../src/domain';
import {cleanProfile, displayName, dueSlot, emptyProfile, routineNotice} from '../src/profile';
import {reminder} from '../src/reminders';

test('scheduled messages and chat agree on deadlines, skip finished tasks and stop on Sunday', () => {
  const date = '2026-12-09';
  const routine = cleanProfile({routines: []}).routines.find(r => r.action === 'upcoming')!;
  const deadline = {...blank(date, '15:30'), title: '과제 제출', deadline: true};
  const next = {...blank('2026-12-13', '10:00'), title: '독서 모임'};
  const items = [next, deadline, {...blank('2026-12-14', '12:30'), title: '팀 회의'},
    {...blank(date, '10:00'), title: '아침 회의'}, {...blank(date, '18:30'), title: '저녁 식사'},
    {...deadline, id: 'done', done: true}, {...blank(date, '16:30'), title: '병원 예약', monthly: false}];
  const message = reminder(items, date, 16 * 60)!;
  assert.deepEqual(message.week, [deadline, next]);
  assert.match(message.text, /과제 제출.*오늘 오후 3시 30분/);
  assert.equal(routineNotice(routine, items, date, 16 * 60).body, message.text);
  assert.equal(dueSlot(routine, date, 9 * 60), date + ' 09:00');
  assert.equal(dueSlot({...routine, lastRun: date + ' 09:00'}, date, 12 * 60), undefined);
  assert.equal(dueSlot(routine, date, 13 * 60), date + ' 13:00');
  assert.equal(dueSlot(routine, date, 22 * 60), undefined);
  assert.equal(reminder([{...deadline, done: true}], date), undefined);
});

test('recovery preserves records across popups, name entry, calendar and full chat', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://daru.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const {TodayWindow, ChatWindow} = await import('../src/components/Popups');
  const key = 'daru.preview.records.v1';
  const profileKey = 'daru.preview.profile.v1';
  const item = {...blank(today(), '17:00'), title: '자료 제출', deadline: true, category: '공부'};
  const profile = {...emptyProfile(), routines: [], learnedAt: today()};
  localStorage.setItem(profileKey, JSON.stringify(profile));
  localStorage.setItem('daru.agent.greeted', today());
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({sound: false}));
  try {
    for (const Window of [ChatWindow, TodayWindow, App]) {
      localStorage.setItem(key, 'bad data');
      const ui = render(React.createElement(Window));
      const retry = await ui.findByRole('button', {name: '다시 불러오기'});
      assert.ok(!ui.queryByRole('button', {name: '점심 식사 완료'}));
      assert.equal(localStorage.getItem(key), 'bad data');
      localStorage.setItem(key, JSON.stringify([item]));
      fireEvent.click(retry);
      await waitFor(() => assert.ok(!ui.queryByText('다시 불러오기')));
      if (Window === TodayWindow) {
        fireEvent.click(ui.getByRole('button', {name: '점심 식사 완료'}));
        const records = JSON.parse(localStorage.getItem(key)!);
        assert.deepEqual(records[0], item);
        assert.equal(records.length, 2);
        assert.equal(records[1].done, true);
      }
      if (Window === App) {
        fireEvent.change(await ui.findByLabelText('채팅에서 부를 이름'), {target: {value: ' 예안님 '}});
        fireEvent.click(ui.getByRole('button', {name: '이름 저장'}));
        await waitFor(() => assert.ok(!ui.queryByText('어떻게 불러 드릴까요?')));
        assert.equal(displayName(JSON.parse(localStorage.getItem(profileKey)!).name), '예안님, ');
        fireEvent.click(ui.getByRole('button', {name: '플롭'}));
        assert.equal(ui.container.querySelector('.brief-sentence'),null);
        const schedule=ui.getByRole('region',{name:'함께 보는 시간표'});
        assert.ok(schedule.querySelector('.tl-scroll'));
        fireEvent.click(ui.getAllByLabelText(/자료 제출.*완료/)[0]);
        await waitFor(()=>assert.equal(JSON.parse(localStorage.getItem(key)!)[0].done,true));
        fireEvent.keyDown(document.body, {key: 'z', code: 'KeyZ', metaKey: true});
        await waitFor(()=>assert.equal(JSON.parse(localStorage.getItem(key)!)[0].done,false));
      }
      cleanup();
    }
  } finally {
    cleanup();
    dom.window.close();
  }
});
