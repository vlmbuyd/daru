import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {blank, inMonthView, validate, type Item} from '../src/domain';
import {birthdayItem, birthdayList, birthdaysNear, isBirthday} from '../src/birthdays';
import {once, repeatDates, saveOccurrences} from '../src/series';
import {weekAhead} from '../src/reminders';
import {loadPrefs, PREFS_KEY} from '../src/prefs';
import {emptyProfile} from '../src/profile';

test('birthdays recur from one local record, including year boundaries, leap days and multiple people', () => {
  const a = birthdayItem('새봄', '생일', '2024-02-29', []);
  const b = birthdayItem('하늘', '생일', '2024-02-29', [a]);
  const c = {...blank('2025-01-01'), kind: 'event' as const, title: '가족 생신'};
  const items = [a, b, c];
  const snapshot = structuredClone(items);
  assert.ok(items.every(x => isBirthday(x) && inMonthView(x)));
  assert.deepEqual(birthdayList(items, '2026-12-31').map(row => row.days), [1, 59, 59]);
  assert.equal(birthdayList(items, '2027-01-01')[0].days, 0);
  assert.equal(weekAhead(items, '2026-12-31', 60)[0].date, '2027-01-01');
  assert.equal(birthdaysNear(items, '2028-03-04')[0].date, '2028-02-29');
  assert.equal(birthdaysNear(items, '2027-02-18')[0].id, a.id);
  assert.deepEqual(items, snapshot);
  assert.throws(() => birthdayItem('새봄', '생신', '2028-02-29', items), /같은 이름/);
  assert.ok(birthdayItem('새봄', '생신', '2028-02-29', items, a));
  for (const patch of [{time: '12:00'}, {title: '가족 생신 준비'}, {kind: 'task' as const},
    {google: {id:'external', account:'example', etag:'v1'}}, {routine:true}, {deadline:true}]) {
    assert.equal(isBirthday({...c, ...patch}), false);
  }
});

test('repeat choices are finite, cross weekends and retain edited days and completed work', () => {
  const first = {...blank('2026-12-25', '13:00'), title:'산책', done:true, studyLog:{'2026-12-25':30}};
  const weekdays = {mode:'weekdays' as const, count:4};
  assert.deepEqual(repeatDates(first.date, weekdays), ['2026-12-25','2026-12-28','2026-12-29','2026-12-30']);
  assert.deepEqual(repeatDates(first.date, {mode:'weekly',count:2}), [first.date, '2027-01-01']);
  assert.deepEqual(repeatDates(first.date, {mode:'daily',count:9999}), []);
  const list = saveOccurrences([first], first, first, weekdays);
  validate(list);
  assert.equal(list.length, 4);
  assert.equal(new Set(list.map(x => x.seriesId)).size, 1);
  assert.equal(list[0].id, first.id);
  assert.ok(list.slice(1).every(x => !x.done && !x.studyLog && x.routine));
  const edited = saveOccurrences(list, {...list[2], done:true}, list[2], once);
  assert.equal(edited.filter(x => x.done).length, 2);
  const stopped = saveOccurrences(edited, edited[1], edited[1], {...once, stop:true});
  assert.deepEqual(stopped.map(x => x.id), edited.slice(0,3).map(x => x.id));
  assert.throws(() => saveOccurrences(list, list[0], list[0], weekdays));
});

test('editor stages a category, saves a series and undoes both. Birthdays are separate from tasks.', async t => {
  const dom = new JSDOM('<body></body>', {url:'https://editor.invalid', pretendToBeVisual:true});
  Object.assign(globalThis, {
    window:dom.window, document:dom.window.document, localStorage:dom.window.localStorage, Event:dom.window.Event,
    StorageEvent:dom.window.StorageEvent, HTMLElement:dom.window.HTMLElement,
    requestAnimationFrame:dom.window.requestAnimationFrame, cancelAnimationFrame:dom.window.cancelAnimationFrame,
  });
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
  t.mock.timers.enable({apis:['Date'], now: Date.parse('2026-12-09T09:00:00+09:00')});
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const day = '2026-12-09', recordKey = 'daru.preview.records.v1';
  const entry = {...blank(day, '14:00'), title:'발표 연습', category:'공부', source:'Claude (MCP)'};
  localStorage.setItem(recordKey,JSON.stringify([entry]));
  localStorage.setItem('daru.preview.profile.v1', JSON.stringify({...emptyProfile(), routines:[], learnedAt:day}));
  localStorage.setItem(PREFS_KEY, JSON.stringify({morning:{enabled:false}, sound:false, panelOpen:false}));
  const read = (): Item[] => JSON.parse(localStorage.getItem(recordKey)!);
  const ui = render(React.createElement(App));
  const undo = () => fireEvent.keyDown(document.body, {key:'z',code:'KeyZ',ctrlKey:true});
  try {
    fireEvent.click(await ui.findByRole('button',{name:'발표 연습 수정'}));
    const form = within(ui.getByRole('dialog'));
    const click = (name:string) => fireEvent.click(form.getByRole('button',{name}));
    click('더보기');
    assert.equal(form.queryByText(/원문|MCP/), null);
    click('분류 추가');
    fireEvent.change(form.getByLabelText('분류 이름'),{target:{value:'공 부'}});
    assert.ok(form.getByRole('button',{name:'분류 만들기'}).hasAttribute('disabled'));
    fireEvent.change(form.getByLabelText('분류 이름'),{target:{value:'스피치'}});
    click('분류 만들기');
    assert.ok(!Object.values(loadPrefs().categoryLabels).includes('스피치'));
    fireEvent.change(form.getByLabelText('반복 주기'),{target:{value:'weekly'}});
    click('4회 저장');
    await waitFor(() => assert.ok(!ui.queryByRole('dialog')));
    const key = read()[0].category!;
    assert.ok(key.startsWith('custom:'));
    assert.equal(loadPrefs().categoryLabels[key],'스피치');
    assert.equal(read().length,4);
    assert.ok(read().every(x => x.category === key));
    undo();
    await waitFor(() => {
      assert.deepEqual(read(),[entry]);
      assert.equal(loadPrefs().categoryLabels[key],undefined);
    });
    assert.equal(ui.queryByRole('button',{name:/생일 목록/}), null, 'no birthday button pinned to the toolbar');
    fireEvent.click(ui.getByRole('button',{name:'챙길 날'}));
    fireEvent.click(ui.getByRole('dialog'), {clientX: -5, clientY: -5});
    assert.equal(ui.queryByRole('dialog'), null);
    fireEvent.click(ui.getByRole('button',{name:'챙길 날'}));
    fireEvent.click(ui.getByRole('button',{name:'챙길 날 추가'}));
    fireEvent.change(ui.getByLabelText('이름'),{target:{value:'새봄'}});
    fireEvent.click(ui.getByRole('button',{name:'저장'}));
    await ui.findByText('오늘',{selector:'b.near'});
    assert.equal(read().filter(isBirthday).length,1);
    fireEvent.click(ui.getByRole('button',{name:'챙길 날 창 닫기'}));
    assert.ok(!ui.queryByRole('checkbox',{name:'새봄 생일 완료'}));
    fireEvent.click(ui.getByRole('button',{name:'새봄 생일 수정'}));
    fireEvent.click(ui.getByRole('button',{name:'지우기'}));
    await waitFor(() => assert.equal(read().length,1));
    undo();
    await waitFor(() => assert.equal(read().filter(isBirthday).length,1));
  } finally { cleanup(); dom.window.close(); }
});
