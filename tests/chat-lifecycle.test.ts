import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {blank, today, type Item} from '../src/domain';
import {emptyProfile} from '../src/profile';

const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://chat-test.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage,
  requestAnimationFrame: dom.window.requestAnimationFrame, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent,
});
Object.defineProperty(globalThis, 'navigator', {value: dom.window.navigator, configurable: true});
const React = await import('react');
const {render, fireEvent, waitFor, cleanup, within, act} = await import('@testing-library/react');
const {ChatPanel} = await import('../src/components/AgentChat');
const store = await import('../src/chatStore');
const {setChoice} = await import('../src/modelChoice');

test('pending replies survive close and tab changes, with one save and live conflict checks', async () => {
  localStorage.clear();
  const calls: ((v: string) => void)[] = [];
  let stops = 0, writes = 0;
  window.daru = {
    claudeStatus: async () => ({available: true, models: [{id: 'test', name: '테스트'}]}),
    modelStatus: async () => ({connected: false}),
    getProfile: async () => emptyProfile(), onProfileChanged: () => () => {},
    askAgent: () => new Promise<string>(resolve => calls.push(resolve)),
    cancelAgent: async () => { stops++; },
  } as unknown as NonNullable<Window['daru']>;
  setChoice({provider: 'claude', model: 'test'});
  const recordsRef = {current: [] as Item[]};
  const props = {recordsRef, items: recordsRef.current, onClose() { ui.unmount(); },
    save: async (next: Item[]) => { recordsRef.current = next; writes++; return true; }};
  const mount = (fullPage = false) => render(React.createElement(ChatPanel, {...props, items: recordsRef.current, fullPage}));
  let ui = mount();
  const ask = async (count: number) => {
    await waitFor(() => assert.ok(!ui.queryByText('연결을 확인하고 있어요.')));
    const input = ui.getByLabelText('플롭에게 말하기');
    fireEvent.change(input, {target: {value: '내일 오후 3시 회의 추가해 줘'}});
    fireEvent.keyDown(input, {key: 'Enter'});
    await waitFor(() => assert.equal(calls.length, count));
  };
  try {
    await ask(1);
    fireEvent.click(ui.getByRole('button', {name: '채팅 닫기'}));
    assert.equal(stops, 0);
    ui = mount(true);
    assert.ok(ui.getByLabelText('답을 준비하는 중'));
    fireEvent.change(ui.getByLabelText('플롭에게 말하기'), {target: {value: '두 번째 요청'}});
    fireEvent.keyDown(ui.getByLabelText('플롭에게 말하기'), {key: 'Enter'});
    assert.equal(calls.length, 1);
    ui.unmount();
    const response = JSON.stringify({message: '등록했어요', actions: [{op: 'create', fields: {title: '회의', date: today(), time: '15:00'}}]});
    await act(async () => calls[0](response));
    assert.equal(writes, 1);
    ui = mount();
    assert.ok(ui.getByRole('button', {name: '되돌리기'}));
    assert.equal(ui.queryByLabelText('답을 준비하는 중'), null);
    await ask(2);
    fireEvent.keyDown(ui.getByLabelText('플롭에게 말하기'), {key: 'Escape'});
    recordsRef.current = [{...blank(today()), title: '직접 추가'}];
    await act(async () => calls[1](response.replace('15:00', '17:00').replace('회의', '독서')));
    assert.equal(writes, 1);
    ui = mount(true);
    assert.ok(ui.getByText(/답변하는 동안 일정이 바뀌어/));
    assert.equal(stops, 0);
    await ask(3);
    ui.unmount();
    ui = mount();
    fireEvent.click(ui.getByRole('button', {name: '답변 중단'}));
    await act(async () => calls[2](response));
    assert.equal(stops, 1);
    assert.equal(writes, 1);
  } finally { cleanup(); delete window.daru; }
});

test('Command Enter sends the final dictation even when the end event arrives before a repaint', async () => {
  localStorage.clear();
  setChoice({provider: 'local', model: ''});
  let receive!: (event: import('../src/useDictation').DictationEvent) => void;
  window.daru = {
    getProfile: async () => emptyProfile(), onProfileChanged: () => () => {},
    dictationStatus: async () => ({available: true}),
    startDictation: async () => { receive({type:'ready'}); return {ok:true}; },
    onDictation: (fn: typeof receive) => { receive = fn; return () => {}; },
    stopDictation: async () => { receive({type:'final',text:'오후 세 시 회의'}); receive({type:'end'}); },
  } as unknown as NonNullable<Window['daru']>;
  try {
    const ui = render(React.createElement(ChatPanel, {items: [], save: async () => true, onClose() {}}));
    const input = ui.getByLabelText('플롭에게 말하기') as HTMLTextAreaElement;
    fireEvent.change(input, {target: {value:'내일'}});
    fireEvent.click(await ui.findByRole('button', {name:'받아쓰기 시작'}));
    act(() => receive({type:'partial',text:'오후'}));
    fireEvent.keyDown(input, {key:'Enter',metaKey:true});
    await waitFor(() => assert.equal(store.loadChat().find(e => e.role === 'user')?.text, '내일 오후 세 시 회의'));
    assert.equal(input.value, '');
  } finally { cleanup(); delete window.daru; }
});

test('today stays separate from upcoming reminders across midnight and year boundaries', async () => {
  const {ChatBrief} = await import('../src/components/ChatBrief');
  const items = [
    {...blank('2026-12-31','16:00'), title:'네트워크 스터디'},
    {...blank('2026-12-31','22:30'), title:'팀 회의'},
    {...blank('2027-01-01','15:00'), title:'병원 예약'},
    {...blank('2027-01-02','15:00'), title:'혼자 영화 보기'},
    {...blank('2027-01-03','18:00'), title:'신청서 제출', deadline:true},
    {...blank('2027-01-04','10:00'), title:'완료한 회의', done:true},
    {...blank('2027-01-08','10:00'), title:'다음 주 회의'},
  ];
  const view = (day: string, minute: number) => React.createElement(ChatBrief, {
    day, minute, items, onToggle() {}, onOpen() {}, onWeek() {},
  });
  const ui = render(view('2026-12-31', 14 * 60));
  const titles = (name: string) => within(ui.getByRole('region', {name})).getAllByRole('button').map(b => b.querySelector('span')?.textContent);
  try {
    assert.deepEqual(titles('오늘 할 일'), ['네트워크 스터디', '팀 회의']);
    assert.deepEqual(titles('다가오는 일정'), ['병원 예약', '신청서 제출']);
    ui.rerender(view('2027-01-01', 0));
    assert.deepEqual(titles('오늘 할 일'), ['병원 예약']);
    assert.deepEqual(titles('다가오는 일정'), ['신청서 제출', '다음 주 회의']);
  } finally { cleanup(); }
});
