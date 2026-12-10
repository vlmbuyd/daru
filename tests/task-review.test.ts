import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, blank, today, type Item} from '../src/domain';
import {emptyProfile} from '../src/profile';
import {applyReview, suggestReview, unfinished, type Revision} from '../src/taskReview';
import {reverseRecords} from '../src/undo';

const day = '2026-12-09';
const late = (title: string): Item => ({...blank('2026-12-06'), title});
const p = emptyProfile();

test('suggestions avoid meetings and meals and only apply the selected rows, together with undo', () => {
  const items = [late('도서관'), late('전시 문의'), late('옷 정리'), late('서류 찾기'),
    {...blank(day, '11:00'), title: '통화'}, {...late('예전 일'), done: true}];
  const rows = suggestReview(items, p, day, 605);
  assert.deepEqual(rows.map(x => x.time), ['13:00','14:00','15:00','16:00']);
  const actions: Revision[] = [{...rows[0], action:'schedule'}, {...rows[1], action:'memo'}, {...rows[2], action:'remove'}];
  const result = applyReview(items, p, day, 605, actions);
  assert.equal(result[0].time, '13:00');
  assert.equal(result[1].kind, 'note');
  assert.equal(result[1].date, '');
  assert.equal(result[2], items[3]);
  assert.deepEqual(reverseRecords(items, result)!(result), items);
  assert.throws(() => applyReview([...items, {...blank(day, '13:30'), title: '약속'}], p, day, 605, actions));
  assert.throws(() => applyReview(items, p, day, 810, actions));
  assert.throws(() => applyReview(items.map(x => ({...x, title: x.title + '!'})), p, day, 605, actions));
});

test('review asks about repeated titles and deadlines, keeps routine and external records out', () => {
  const items = [late('답장'), {...late('답장'), date:day, done:true}, {...late('제출'), deadline:true},
    {...late('수업'), routine:true}, late('점심 식사'), {...late('외부'), google:{id:'1', account:'2', etag:'3'}},
    {...late('날짜 없는 일'), date:''}, {...late('생각'), kind:'note' as const}];
  assert.equal(unfinished(items, day).length, 3);
  const rows = suggestReview(items, p, day, 1320);
  assert.match(rows.find(x => x.item.title === '답장')!.reason, /마치셨나요/);
  assert.match(rows.find(x => x.item.title === '제출')!.reason, /마감/);
  assert.equal(rows.find(x => x.item.title === '날짜 없는 일')!.date, addDays(day, 1));
  assert.equal(items[0].done, false);
});

test('panel captures multiple notes without dates, previews and undoes a cleanup in one step', async () => {
  const dom = new JSDOM('<body></body>', {url:'https://panel.invalid', pretendToBeVisual:true});
  const {window} = dom;
  Object.assign(globalThis, {window, document:window.document, localStorage:window.localStorage, HTMLElement:window.HTMLElement,
    Event:window.Event, StorageEvent:window.StorageEvent, requestAnimationFrame:window.requestAnimationFrame, cancelAnimationFrame:window.cancelAnimationFrame});
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const React = await import('react');
  const {render, within, fireEvent, waitFor, cleanup} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const key = 'daru.preview.records.v1';
  const read = (): Item[] => JSON.parse(localStorage.getItem(key)!);
  const before = ['옷 정리','제안서'].map(title => ({...late(title), date:addDays(today(), -4)}));
  localStorage.setItem(key, JSON.stringify(before));
  localStorage.setItem('daru.preview.prefs.v1', JSON.stringify({panelOpen:true,panelView:'today',morning:{enabled:false},sound:false}));
  try {
    const ui = render(React.createElement(App));
    const panel = within(await ui.findByLabelText('할 일 패널'));
    assert.equal(panel.getByRole('tab',{name:/^날짜별 할 일/}).getAttribute('aria-selected'), 'true');
    await panel.findByRole('tab', {name:/미완료.*2/});
    fireEvent.change(panel.getByLabelText('생각나는 일'), {target:{value:'구상하기\n발표 연습'}});
    fireEvent.click(panel.getByRole('button', {name: '메모에 담기'}));
    await panel.findByText('발표 연습');
    // Thrown-in thoughts land in 미완료 together with the tasks that slipped.
    assert.equal(panel.getByRole('tab',{name:/미완료/}).getAttribute('aria-selected'), 'true');
    assert.ok(panel.getByText('던져 둔 생각') && panel.getByText('지난 할 일'));
    assert.equal(read().filter(x => x.kind === 'note' && !x.date).length, 2);
    fireEvent.click(panel.getByRole('tab', {name:/미완료/}));
    fireEvent.click(panel.getByText('미완료 정리'));
    fireEvent.click(within(panel.getByRole('group', {name:'옷 정리'})).getByText('삭제'));
    fireEvent.click(within(panel.getByRole('group', {name:'제안서'})).getByText('완료'));
    assert.equal(read().length,4);
    fireEvent.click(panel.getByText('2개 적용'));
    await waitFor(() => assert.ok(read().length === 3 && read()[0].done));
    fireEvent.keyDown(globalThis.window, {key:'z', code:'KeyZ', metaKey:true});
    await waitFor(() => assert.deepEqual(read().slice(0,2),before));
  } finally { cleanup(); dom.window.close(); }
});
