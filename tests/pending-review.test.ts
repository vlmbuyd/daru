import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {addDays, blank, splitAtMidnight, type Item} from '../src/domain';
import {emptyProfile} from '../src/profile';
import {pendingRows, pendingMessage} from '../src/pendingReview';

const day = '2027-01-01', yesterday = addDays(day, -1);
const item = (title: string, extra: Partial<Item> = {}): Item =>
  ({...blank(day, '09:00'), title, category: '공부', ...extra});

test('ordinary work appears at its end, and deadlines wait for their own clock', () => {
  const task = item('자료 정리', {kind:'task'});
  const due = item('결산 보고', {deadline:true, dueTime:'12:00'});
  const timedDue = item('행사 마감', {time:'10:00'});
  const list = [task, due, timedDue, item('하루 일정', {time:''}), item('내일 일정', {date:addDays(day, 1)}),
    item('완료', {done:true}), item('메모', {kind:'note'}), item('어제', {date:yesterday})];
  assert.deepEqual(pendingRows(list, day, 599), []);
  assert.deepEqual(pendingRows(list, day, 600).map(x => x.item), [timedDue, task]);
  assert.deepEqual(pendingRows(list, day, 720).map(x => x.item), [due, timedDue, task]);
  assert.equal(pendingRows([task], day, 600)[0].key, pendingRows([{...task, title:'제목 수정'}], day, 720)[0].key);
  assert.notEqual(pendingRows([task], day, 600)[0].key, pendingRows([{...task, time:'11:00'}], day, 720)[0].key);
  assert.match(pendingMessage(pendingRows([due], day, 720)), /12:00 마감/);
  assert.match(pendingMessage(pendingRows(list, day, 720)), /3건/);
});

test('after midnight review the actual end, not the first half of a split record', () => {
  const late = item('야간 일정', {date:yesterday, time:'23:30', duration:90});
  const split = splitAtMidnight(late, 'continued');
  const due = item('어제 자정 마감', {date:yesterday, dueTime:'24:00'});
  assert.deepEqual(pendingRows([late], yesterday, 1439), []);
  assert.deepEqual(pendingRows([late], day, 59), []);
  assert.equal(pendingRows([late], day, 60)[0].end, 60);
  assert.deepEqual(pendingRows(split, day, 59), []);
  assert.deepEqual(pendingRows(split, day, 60).map(row => row.item.id), ['continued']);
  assert.deepEqual(pendingRows([due], yesterday, 1439), []);
  assert.equal(pendingRows([due], day, 0)[0].end, 0);
  assert.deepEqual(pendingRows([item('취침', {date:yesterday, time:'23:00', id:'daily:' + yesterday + ':bed'})], day, 0), []);
});

test('calendar and chat share review, skip a routine for one day, undo, edit and remember notices', async t => {
  t.mock.timers.enable({apis:['Date'], now:Date.parse(day + 'T13:05:00+09:00')});
  const dom = new JSDOM('<body></body>', {url:'https://review.invalid', pretendToBeVisual:true});
  const {window} = dom;
  Object.assign(globalThis, {window, document:window.document, HTMLElement:window.HTMLElement, localStorage:window.localStorage,
    requestAnimationFrame:window.requestAnimationFrame, cancelAnimationFrame:window.cancelAnimationFrame,
    Event:window.Event, StorageEvent:window.StorageEvent});
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const records = 'daru.preview.records.v1', personal = 'daru.preview.profile.v1';
  const work = item('제안서 정리', {kind:'task'}), original = [work];
  const profile = {...emptyProfile(), routines:[], learnedAt:day, name:'가람'};
  profile.daily.slots.sleep.on = false;
  profile.daily.slots.breakfast.on = false;
  localStorage.setItem(records, JSON.stringify(original));
  localStorage.setItem(personal, JSON.stringify(profile));
  localStorage.setItem('daru.agent.greeted', day);
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({panelOpen:false, morning:{enabled:false}, sound:false}));
  const read = (): Item[] => JSON.parse(localStorage.getItem(records)!);
  const skipped = (): string[] => JSON.parse(localStorage.getItem(personal)!).daily.skipped;
  Object.defineProperty(document, 'hidden', {configurable:true, value:true});
  let ui = render(React.createElement(App));
  const review = () => within(ui.getByRole('region', {name:'예정 시간이 지난 일정'}));
  const action = (name: string) => fireEvent.click(review().getByRole('button', {name}));
  const undo = async () => fireEvent.click(await ui.findByRole('button', {name:'되돌리기'}));
  try {
    await waitFor(() => assert.equal((ui.getByTestId('slot-' + day + '-15') as HTMLButtonElement).disabled, false));
    assert.ok(!ui.queryByRole('button', {name:/일정 확인하기/}));
    assert.equal(localStorage.getItem('daru.pendingReview.v1'), null);
    Object.defineProperty(document, 'hidden', {configurable:true, value:false});
    fireEvent(document, new Event('visibilitychange'));
    const notice = await ui.findByRole('button', {name:/일정 확인하기/});
    assert.match(notice.textContent!, /2건/);
    fireEvent.click(notice);
    assert.ok(ui.getByLabelText('할 일 패널'));
    assert.deepEqual(read(), original);
    action('점심 식사 오늘만 건너뛰기');
    await waitFor(() => assert.deepEqual(skipped(), ['daily:' + day + ':lunch']));
    assert.deepEqual(read(), original);
    assert.ok(!review().queryByText('점심 식사'));
    await undo();
    await waitFor(() => assert.deepEqual(skipped(), []));
    assert.ok(review().getByText('점심 식사'));
    action('점심 식사 완료로 표시');
    await waitFor(() => assert.ok(read().some(x => x.title === '점심 식사' && x.done)));
    await undo();
    await waitFor(() => assert.deepEqual(read(), original));
    action('제안서 정리 알림 숨기기');
    assert.deepEqual(read(), original);
    assert.ok(!review().queryByText(work.title));
    await undo();
    await waitFor(() => assert.ok(review().getByText(work.title)));
    action('제안서 정리 완료로 표시');
    await waitFor(() => assert.equal(read()[0].done, true));
    await undo();
    await waitFor(() => assert.equal(read()[0].done, false));
    assert.ok(!ui.queryByRole('button', {name:/일정 확인하기/}));
    fireEvent.click(within(document.querySelector('.rail')!).getByRole('button', {name:'플롭'}));
    const details=ui.container.querySelector<HTMLDetailsElement>('.chat-review');if(details)details.open=true;
    assert.ok(within(ui.getByLabelText('함께 보는 시간표')).getByRole('region', {name:'예정 시간이 지난 일정'}));
    action('제안서 정리 시간 수정');
    const editor = within(ui.getByRole('dialog'));
    fireEvent.change(editor.getByLabelText('시작'), {target:{value:'15:00'}});
    fireEvent.click(editor.getByRole('button', {name:/저장$|^완료$/}));
    await waitFor(() => assert.equal(read()[0].time, '15:00'));
    await waitFor(() => assert.ok(!ui.queryByRole('dialog')));
    assert.ok(!review().queryByText(work.title));
    cleanup();
    ui = render(React.createElement(App));
    await ui.findByRole('region', {name:'예정 시간이 지난 일정'});
    assert.ok(!ui.queryByRole('button', {name:/일정 확인하기/}));
    assert.ok(review().getByText('점심 식사'));
    t.mock.timers.tick(3 * 3600000);
    fireEvent.focus(globalThis.window);
    const later = await ui.findByRole('button', {name:/일정 확인하기/});
    assert.match(later.textContent!, /제안서 정리/);
    assert.doesNotMatch(later.textContent!, /점심 식사/);
  } finally { cleanup(); dom.window.close(); }
});
