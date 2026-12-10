import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {addDays, longDate, shortDate, today} from '../src/domain';

const KEY = 'daru.preview.records.v1';
type Row = {title: string; date: string; time: string; duration: number; done: boolean};
const stored = () => JSON.parse(localStorage.getItem(KEY) || '[]') as Row[];
const find = (title: string) => stored().find(x => x.title === title)!;

test('browser preview: agent chat, review, edit, keyboard move, complete, delete, views, brain dump', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {url: 'https://daru-test.invalid', pretendToBeVisual: true});
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
  });
  Object.defineProperty(globalThis, 'navigator', {value: dom.window.navigator, configurable: true});
  Object.defineProperty(dom.window, 'innerWidth', {value: 1280, configurable: true});
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};

  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup, within} = await import('@testing-library/react');
  const {App} = await import('../src/App');
  const t = today(), tomorrow = addDays(t, 1);

  let ui = render(React.createElement(App));
  await waitFor(() => assert.ok(!(ui.getByRole('button', {name: `${shortDate(t)} 10시 추가`}) as HTMLButtonElement).disabled));

  // 5-day view by default; 하루, 5일, 주간, 월간, 연간.
  assert.equal(ui.queryByText(/00:00–10:00/), null);
  const views = ui.getByLabelText('보기') as HTMLSelectElement;
  assert.equal(views.value, '5day');
  assert.deepEqual([...views.options].map(o => o.value), ['day', '5day', 'week', 'month', 'year']);

  // A letter that is not a view key opens nothing; the chat opens from its button or ⌘K.
  fireEvent.keyDown(document.body, {key: 'k', code: 'KeyK'});
  assert.equal(ui.queryByRole('region', {name: '다루 채팅'}), null);
  fireEvent.keyDown(document.body, {key: 'k', code: 'KeyK', metaKey: true});
  const chat = ui.getByRole('region', {name: '다루 채팅'});
  const input = within(chat).getByLabelText('다루에게 말하기') as HTMLTextAreaElement;

  // A clear request is saved directly, with an undo in the chat.
  fireEvent.change(input, {target: {value: '내일 오후 3시 샘플 회의'}});
  fireEvent.keyDown(input, {key: 'Enter'});
  await waitFor(() => assert.equal(find('샘플 회의')?.time, '15:00'));
  assert.equal(find('샘플 회의').date, tomorrow);
  await waitFor(() => assert.ok(within(chat).getByRole('button', {name: '되돌리기'})));

  // An ambiguous time stops for a short review.
  fireEvent.change(input, {target: {value: '내일 3시 샘플 운동'}});
  fireEvent.keyDown(input, {key: 'Enter'});
  const review = await waitFor(() => within(chat).getByLabelText('저장 전 확인'));
  assert.equal(stored().length, 1, 'nothing is saved before review');
  fireEvent.click(within(review).getByRole('button', {name: /오전 3:00/}));
  fireEvent.click(within(review).getByRole('button', {name: /1개 저장/}));
  await waitFor(() => assert.equal(find('샘플 운동')?.time, '03:00'));

  // Enter during Hangul composition never submits; a briefing works without a model.
  fireEvent.change(input, {target: {value: '샘플 메모'}});
  fireEvent.keyDown(input, {key: 'Enter', isComposing: true, keyCode: 229});
  assert.equal(stored().length, 2);
  // ...but one Enter is enough: it sends once the syllable is committed, and the echo Enter is ignored.
  fireEvent.change(input, {target: {value: '모레 오후 5시 샘플 한글'}});
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, {key: 'Enter', isComposing: true, keyCode: 229});
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, {key: 'Enter'});
  await waitFor(() => assert.ok(find('샘플 한글')));
  await new Promise(r => setTimeout(r, 50));
  assert.equal(stored().filter(x => x.title === '샘플 한글').length, 1);
  fireEvent.change(input, {target: {value: '오늘 브리핑해 줘'}});
  fireEvent.keyDown(input, {key: 'Enter'});
  await waitFor(() => assert.ok(within(chat).getByText(/오늘은 잡힌 일정이 없어요/)));
  fireEvent.keyDown(input, {key: 'Escape'});
  assert.equal(ui.queryByRole('region', {name: '다루 채팅'}), null);

  // Records survive a restart.
  cleanup();
  ui = render(React.createElement(App));
  await waitFor(() => assert.ok(ui.getAllByRole('button', {name: '샘플 회의 수정'}).length >= 1));

  // Complete and undo.
  assert.ok(ui.getByRole('checkbox', {name: '샘플 회의 완료'}), 'events can be completed too');
  fireEvent.click(ui.getAllByRole('checkbox', {name: '샘플 운동 완료'})[0]);
  await waitFor(() => assert.equal(find('샘플 운동').done, true));
  fireEvent.click(ui.getByRole('button', {name: '되돌리기'}));
  await waitFor(() => assert.equal(find('샘플 운동').done, false));

  // The editor focuses the title, saves, and returns focus to the opener.
  const opener = ui.container.querySelector<HTMLElement>('.ev .ev-body[aria-label="샘플 회의 수정"]')!;
  opener.focus();
  fireEvent.click(opener);
  const title = ui.getByLabelText('제목') as HTMLInputElement;
  await waitFor(() => assert.equal(document.activeElement, title));
  fireEvent.change(title, {target: {value: '샘플 회의 수정됨'}});
  fireEvent.click(ui.getByRole('button', {name: /^(저장|완료)$/}));
  await waitFor(() => assert.ok(find('샘플 회의 수정됨')));
  await waitFor(() => assert.equal((document.activeElement as HTMLElement)?.getAttribute('aria-label'), '샘플 회의 수정됨 수정'));

  // Keyboard moves match dragging: 15 minutes, length, and day.
  const card = () => ui.container.querySelector<HTMLElement>('.ev .ev-body[aria-label="샘플 회의 수정됨 수정"]')!;
  fireEvent.keyDown(card(), {key: 'ArrowDown', altKey: true});
  await waitFor(() => assert.equal(find('샘플 회의 수정됨').time, '15:15'));
  fireEvent.keyDown(card(), {key: 'ArrowDown', altKey: true, shiftKey: true});
  await waitFor(() => assert.equal(find('샘플 회의 수정됨').duration, 75));
  fireEvent.keyDown(card(), {key: 'ArrowRight', altKey: true});
  await waitFor(() => assert.equal(find('샘플 회의 수정됨').date, addDays(tomorrow, 1)));

  // Upcoming reminders include scheduled tasks without a duplicate today filter.
  const panel = ui.getByRole('complementary', {name: '할 일 패널'});
  assert.ok(within(panel).getByRole('tab', {name: /^날짜별 할 일/}));
  fireEvent.click(ui.getByRole('button', {name: `${longDate(tomorrow)} 할 일 보기, 미완료 1개`}));
  assert.ok(within(panel).getByRole('checkbox', {name: '샘플 운동 완료'}));
  assert.equal(views.value, '5day');
  fireEvent.click(within(panel).getByRole('button', {name: '전날 할 일'}));
  assert.equal(within(panel).queryByRole('checkbox', {name: '샘플 운동 완료'}), null);
  fireEvent.click(within(panel).getByRole('button', {name: '다음 날 할 일'}));
  assert.ok(within(panel).getByRole('checkbox', {name: '샘플 운동 완료'}));
  fireEvent.click(within(panel).getByRole('tab', {name: /^다가오는 일정/}));
  assert.ok(within(panel).getByRole('checkbox', {name: '샘플 운동 완료'}));

  // Delete and undo.
  fireEvent.click(within(panel).getByRole('button', {name: '샘플 운동 수정'}));
  fireEvent.click(ui.getByRole('button', {name: '삭제'}));
  await waitFor(() => assert.equal(stored().some(x => x.title === '샘플 운동'), false));
  fireEvent.click(ui.getByRole('button', {name: '되돌리기'}));
  await waitFor(() => assert.ok(find('샘플 운동')));

  // Letters switch views by physical key (M 월간, W 주간, D 하루), on the Korean layout too; ⌘1~⌘5 still work.
  fireEvent.keyDown(document.body, {key: 'ㅡ', code: 'KeyM'});
  assert.equal(ui.container.querySelectorAll('.m-day:not([inert])').length, 42);
  fireEvent.keyDown(document.body, {key: 'ㅈ', code: 'KeyW'});
  assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'week');
  fireEvent.keyDown(document.body, {key: 'ㅇ', code: 'KeyD'});
  assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'day');
  fireEvent.keyDown(document.body, {key: '2', code: 'Digit2', ctrlKey: true});
  assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, '5day');
  fireEvent.keyDown(document.body, {key: 'd', code: 'KeyD'});

  // 하루 has a brain dump next to the timeline; a note can become a task.
  const dump = ui.getByLabelText('하루 메모 입력') as HTMLInputElement;
  for (const line of ['샘플 생각 하나', '샘플 생각 둘']) {
    fireEvent.change(dump, {target: {value: line}});
    fireEvent.keyDown(dump, {key: 'Enter'});
    await waitFor(() => assert.equal(dump.value, ''));
    // One Enter per thought; a second Enter within 150ms counts as the IME echo.
    await new Promise(r => setTimeout(r, 170));
  }
  await waitFor(() => assert.equal(stored().filter(x => x.title.startsWith('샘플 생각')).length, 2));
  fireEvent.click(ui.getByRole('button', {name: '샘플 생각 하나 할 일로 바꾸기'}));
  await waitFor(() => assert.equal((find('샘플 생각 하나') as Row & {kind: string}).kind, 'task'));

  // The corner button folds the early hours and the band unfolds them.
  fireEvent.click(ui.getByRole('button', {name: '0시–7시 접기'}));
  assert.ok(ui.getByRole('button', {name: /0시–7시 펼치기, 숨긴 일정/}));
  fireEvent.click(ui.getByRole('button', {name: '0시–7시 펼치기'}));
  assert.equal(ui.queryByRole('button', {name: /0시–7시 펼치기, 숨긴 일정/}), null);
  fireEvent.change(ui.getByLabelText('보기'), {target: {value: '5day'}});
  fireEvent.click(ui.getByRole('button', {name: `${longDate(t)} 하루 보기`}));
  assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'day');

  // Zoom lives in the options popover and is remembered.
  fireEvent.change(ui.getByLabelText('보기'), {target: {value: '5day'}});
  fireEvent.click(ui.getByRole('button', {name: '시간표 보기 설정'}));
  const height = () => JSON.parse(localStorage.getItem('daru.preview.prefs.v1') || '{}').hourHeight;
  const before = height();
  fireEvent.click(ui.getByRole('button', {name: '시간표 확대'}));
  await waitFor(() => assert.notEqual(height(), before));

  // Dragging over empty slots opens the editor with that range (13:00–15:00).
  const day = addDays(t, 3);
  const slotTop = (h: number) => parseFloat(ui.getByTestId(`slot-${day}-${h}`).style.top);
  fireEvent.pointerDown(ui.getByTestId(`slot-${day}-13`), {pointerType: 'mouse', button: 0, clientY: slotTop(13) + 1});
  fireEvent.pointerMove(window, {pointerType: 'mouse', clientY: slotTop(14) + 5});
  await waitFor(() => assert.ok(ui.container.querySelector('.ev-new')));
  fireEvent.pointerMove(window, {pointerType: 'mouse', clientY: slotTop(15)});
  await waitFor(() => assert.equal(ui.container.querySelector('.ev-new .ev-meta')?.textContent, '13:00–15:00'));
  fireEvent.pointerUp(window, {pointerType: 'mouse'});
  const newTitle = ui.getByLabelText('제목') as HTMLInputElement;
  await waitFor(() => assert.equal(document.activeElement, newTitle));
  assert.equal(ui.container.querySelector('.ev-new .ev-meta')?.textContent, '13:00–15:00');
  fireEvent.change(newTitle, {target: {value: '샘플 끌어 만든 일정'}});
  fireEvent.click(ui.getByRole('button', {name: /^(저장|완료)$/}));
  await waitFor(() => assert.ok(find('샘플 끌어 만든 일정')));
  assert.deepEqual([find('샘플 끌어 만든 일정').date, find('샘플 끌어 만든 일정').time, find('샘플 끌어 만든 일정').duration], [day, '13:00', 120]);

  // A two-finger swipe slides the days with the fingers and settles on the nearest day:
  // fingers left goes forward, fingers right goes back, a long swipe goes further.
  const heading = () => ui.getByRole('heading', {level: 1}).textContent;
  fireEvent.keyDown(document.body, {key: 'd', code: 'KeyD'});
  fireEvent.keyDown(document.body, {key: 't', code: 'KeyT'});
  await waitFor(() => assert.equal(heading(), longDate(t)));
  const calendar = ui.getByRole('region', {name: '캘린더'});
  // jsdom has no layout, so one day column counts as 700px here.
  fireEvent.wheel(calendar, {deltaX: 60, deltaY: 0});
  await waitFor(() => assert.equal(heading(), longDate(addDays(t, 1))), {timeout: 2000});
  fireEvent.wheel(calendar, {deltaX: 700 * 2.2, deltaY: 0});
  await waitFor(() => assert.equal(heading(), longDate(addDays(t, 3))), {timeout: 2000});
  fireEvent.wheel(calendar, {deltaX: -700 * 3, deltaY: 0});
  await waitFor(() => assert.equal(heading(), longDate(t)), {timeout: 2000});
  await new Promise(r => setTimeout(r, 200));
  fireEvent.wheel(calendar, {deltaX: 0, deltaY: 120});
  await new Promise(r => setTimeout(r, 200));
  assert.equal(heading(), longDate(t));
  // The next and previous buttons glide the same way.
  fireEvent.click(ui.getByRole('button', {name: '다음 날'}));
  await waitFor(() => assert.equal(heading(), longDate(addDays(t, 1))), {timeout: 2000});
  fireEvent.keyDown(document.body, {key: 't', code: 'KeyT', metaKey: true});
  await waitFor(() => assert.equal(heading(), longDate(t)), {timeout: 2000});

  // The year view shows the grass and opens months.
  fireEvent.keyDown(document.body, {key: 'y', code: 'KeyY'});
  assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'year');
  assert.equal(heading(), `${t.slice(0, 4)}년`);
  assert.ok(ui.container.querySelectorAll('.y-grass .y-cell').length >= 365);
  fireEvent.click(ui.getByRole('button', {name: /^1월 월간 보기/}));
  assert.equal((ui.getByLabelText('보기') as HTMLSelectElement).value, 'month');
  assert.equal(heading(), `${t.slice(0, 4)}년 1월`);

  // Stats: periods switch between week, month and year, and the grass covers a year.
  fireEvent.click(ui.getByRole('button', {name: '통계'}));
  assert.ok(ui.getByRole('heading', {name: '통계'}));
  assert.match(ui.container.querySelector('.stats-head p')!.textContent!, new RegExp(`${t.slice(0, 4)}년 ${Number(t.slice(5, 7))}월`));
  fireEvent.click(ui.getByRole('button', {name: '년'}));
  assert.equal(ui.container.querySelector('.stats-head p')!.textContent, t.slice(0, 4) + '년');
  assert.equal(ui.container.querySelectorAll('.flow-col').length, 12);
  fireEvent.click(ui.getByRole('button', {name: '주'}));
  assert.equal(ui.container.querySelectorAll('.flow-col').length, 7);
  assert.equal(ui.container.querySelectorAll('.grass-cells .y-cell').length, 53 * 7);

  // Routines: defaults are listed, can be paused, and new ones are added.
  fireEvent.click(ui.getByRole('button', {name: '루틴'}));
  await waitFor(() => assert.ok(ui.getByRole('button', {name: '오늘 할 일 브리핑 루틴 편집'})));
  const profile = () => JSON.parse(localStorage.getItem('daru.preview.profile.v1') || '{}');
  fireEvent.click(ui.getByRole('switch', {name: '오늘 할 일 브리핑 켜기'}));
  await waitFor(() => assert.equal(profile().routines.find((x: {id: string}) => x.id === 'morning-brief').on, false));
  fireEvent.click(ui.getByRole('button', {name: /새 루틴/}));
  const editor = ui.getByRole('complementary', {name: '새 루틴'});
  fireEvent.change(within(editor).getByLabelText('이름'), {target: {value: '샘플 스트레칭'}});
  fireEvent.click(within(editor).getByRole('radio', {name: '요일 지정'}));
  fireEvent.change(within(editor).getByLabelText('알림 내용'), {target: {value: '일어나서 스트레칭'}});
  fireEvent.click(within(editor).getByRole('button', {name: '추가'}));
  await waitFor(() => assert.ok(profile().routines.some((x: {title: string; days: number[]}) => x.title === '샘플 스트레칭' && x.days.join() === '1,2,3,4,5')));
  assert.ok(ui.getByText(/평일 오전 9:00/));

  // Memory: what the person writes is kept and shown in settings; the chat can add to it too.
  fireEvent.click(ui.getByRole('button', {name: '설정'}));
  // Settings are split into tabs.
  assert.deepEqual(ui.getAllByRole('tab').map(x => x.textContent), ['일반', '계정', '다루', '대화와 받아쓰기', '단축키', '기억', '연결', '저장과 백업', '업데이트']);
  fireEvent.click(ui.getByRole('tab', {name: '단축키'}));
  assert.ok(ui.getByRole('button', {name: '월간 보기 단축키 M, 바꾸기'}));
  fireEvent.click(ui.getByRole('tab', {name: '기억'}));
  fireEvent.change(ui.getByLabelText('기억할 것'), {target: {value: '샘플 오전 집중'}});
  fireEvent.click(ui.getByRole('button', {name: '기억하기'}));
  await waitFor(() => assert.ok(profile().memory.some((m: {text: string}) => m.text === '샘플 오전 집중')));
  assert.ok(ui.getByText('샘플 오전 집중'));

  cleanup();
  dom.window.close();
});
