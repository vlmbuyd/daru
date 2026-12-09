import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {blank, today, type Item} from '../src/domain';
import {emptyProfile} from '../src/profile';
import {appliedVersions, canUndo, staleReview} from '../src/chatChanges';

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

test('legacy chat, searchable conversations, title, separate draft, popup and routine deduplication', async () => {
  localStorage.setItem('daru.chat.v1', JSON.stringify([{id: 'old', role: 'user', at: 1, text: '예전 대화'}]));
  const props = {items: [], save: async () => true, onClose() {}};
  let ui = render(React.createElement(ChatPanel, {...props, fullPage: true}));
  const button = (name: string) => ui.getByRole('button', {name});
  const input = () => ui.getByLabelText('다루에게 말하기') as HTMLTextAreaElement;
  assert.ok(ui.getAllByText('예전 대화').length);
  fireEvent.change(input(), {target: {value: '이어서 보낼 초안'}});
  fireEvent.click(button('새 대화'));
  assert.equal(input().value, '');
  assert.equal(store.loadChat().length, 0);
  fireEvent.change(input(), {target: {value: '내일 일정 알려 줘'}});
  fireEvent.keyDown(input(), {key: 'Enter'});
  await waitFor(() => assert.equal(store.loadChat().length, 2));
  fireEvent.click(button('대화 목록'));
  fireEvent.change(ui.getByLabelText('대화 검색'), {target: {value: '예전'}});
  assert.ok(!ui.queryByRole('button', {name: '내일 일정 알려 줘'}));
  fireEvent.click(button('예전 대화 제목 변경'));
  fireEvent.change(ui.getByLabelText('대화 제목'), {target: {value: '겨울 계획'}});
  fireEvent.click(button('저장'));
  fireEvent.click(button('겨울 계획'));
  assert.equal(input().value, '이어서 보낼 초안');
  assert.equal(localStorage.getItem('daru.chat.v1'), null);
  cleanup();
  ui = render(React.createElement(ChatPanel, props));
  assert.equal(input().value, '이어서 보낼 초안');
  fireEvent.click(button('대화 목록'));
  fireEvent.click(button('내일 일정 알려 줘 삭제'));
  fireEvent.click(button('대화 삭제'));
  assert.equal(store.loadChats().threads.length, 1);
  cleanup();
  const message = {text: '기상 시간', role: 'agent' as const, routine: 'wake@2026-12-09'};
  store.pushChat(message);
  store.newChat();
  store.pushChat(message);
  assert.equal(store.allChatEntries().filter(e => e.routine === message.routine).length, 1);
});

test('edited messages require review, which survives closing and reopening the panel', async () => {
  store.newChat();
  let saved: Item[] = [];
  function Harness() {
    const [items, setItems] = React.useState(saved);
    return React.createElement(ChatPanel, {items, fullPage: true, save: async next => { saved = next; setItems(next); return true; }, onClose() {}});
  }
  let ui = render(React.createElement(Harness));
  const input = () => ui.getByLabelText('다루에게 말하기') as HTMLTextAreaElement;
  const send = (value: string) => {
    fireEvent.change(input(), {target: {value}});
    fireEvent.keyDown(input(), {key: 'Enter'});
  };
  send('내일 오후 3시 점검');
  await waitFor(() => assert.ok(ui.getByRole('button', {name: '되돌리기'})));
  assert.equal(saved.length, 1);
  assert.ok(!ui.queryByRole('button', {name: '다시 답변'}));
  fireEvent.change(input(), {target: {value: '기존 초안'}});
  fireEvent.click(ui.getByRole('button', {name: '수정'}));
  assert.equal(input().value, '내일 오후 3시 점검');
  send('내일 오후 5시 발표');
  await waitFor(() => assert.ok(ui.getByLabelText('저장 전 확인')));
  assert.equal(saved.length, 1);
  assert.equal(input().value, '기존 초안');
  cleanup();
  ui = render(React.createElement(Harness));
  const review = ui.getByLabelText('저장 전 확인');
  fireEvent.click(within(review).getByRole('button', {name: '1개 저장'}));
  await waitFor(() => assert.equal(Boolean(ui.queryByLabelText('저장 전 확인')), false));
  assert.equal(saved.length, 2);
  assert.equal(saved[1].time, '17:00');
  cleanup();
});

test('undo and review refuse to overwrite records edited in the schedule panel', () => {
  const original = {...blank(today(), '09:00'), title: '산책'};
  const after = {...original, done: true, updatedAt: '2026-12-09T02:00:00Z'};
  const changed = {...after, time: '10:00', updatedAt: '2026-12-09T03:00:00Z'};
  const undo = {previous: [original], added: []};
  const entry = {id: 'm', at: Date.now(), role: 'agent' as const, text: '완료', undo, applied: appliedVersions([after], undo)};
  assert.ok(canUndo([after], entry));
  assert.ok(!canUndo([changed], entry));
  assert.ok(!canUndo([], entry));
  assert.ok(staleReview([changed], [{key: 'edit', line: '', item: after, before: original, warnings: []}]));
  assert.ok(canUndo([], {...entry, applied: appliedVersions([], undo)}));
});

test('cancellation discards late model actions, and replying to a changed schedule does not overwrite it', async () => {
  store.newChat();
  const calls: ((reply: string) => void)[] = [];
  let sentId: string | undefined;
  let stoppedId: string | undefined;
  window.daru = {
    claudeStatus: async () => ({available: true, models: [{id: 'test', name: '테스트'}]}),
    modelStatus: async () => ({connected: false}),
    getProfile: async () => emptyProfile(), onProfileChanged: () => () => {},
    askAgent: (_provider: string, _history: unknown, _model: string, requestId: string) => {
      sentId = requestId;
      return new Promise<string>(resolve => { calls.push(resolve); });
    },
    cancelAgent: async (requestId: string) => { stoppedId = requestId; },
  } as unknown as NonNullable<Window['daru']>;
  setChoice({provider: 'claude', model: 'test'});
  let writes = 0;
  const props = {fullPage: true, onClose() {}, save: async () => { writes++; return true; }};
  const ui = render(React.createElement(ChatPanel, {...props, items: []}));
  const input = ui.getByLabelText('다루에게 말하기');
  await waitFor(() => assert.ok(ui.getByRole('button', {name: '대화 모델: 테스트'})));
  fireEvent.change(input, {target: {value: '오후 3시 강의 등록해 줘'}});
  fireEvent.keyDown(input, {key: 'Enter'});
  await waitFor(() => assert.equal(calls.length, 1));
  fireEvent.click(ui.getByRole('button', {name: '답변 중단'}));
  assert.ok(sentId);
  assert.equal(stoppedId, sentId);
  const reply = JSON.stringify({message: '저장했어요', actions: [{op: 'create', fields: {title: '강의', date: today(), time: '15:00'}}]});
  await act(async () => calls[0](reply));
  assert.equal(writes, 0);
  fireEvent.click(ui.getByRole('button', {name: '다시 시도'}));
  await waitFor(() => assert.equal(calls.length, 2));
  ui.rerender(React.createElement(ChatPanel, {...props, items: [{...blank(today()), title: '직접 추가'}]}));
  await act(async () => calls[1](reply));
  assert.ok(ui.getByText(/답변하는 동안 일정이 바뀌어/));
  assert.equal(writes, 0);
  cleanup();
  delete window.daru;
});

test('a failed catalog lookup keeps the draft and the selected model until the user sends again', async () => {
  store.newChat();
  let connected = false;
  let writes = 0;
  const calls: string[] = [];
  window.daru = {
    claudeStatus: async () => ({available: false, models: []}),
    modelStatus: async () => ({connected: true}),
    listModels: async () => {
      if (!connected) throw Error('offline');
      return [{id: 'fixture', name: '테스트 모델'}];
    },
    askAgent: async (provider: string, _history: unknown, model: string) => {
      calls.push(provider + ':' + model);
      return JSON.stringify({message: '확인했어요.', actions: []});
    },
    getProfile: async () => emptyProfile(), onProfileChanged: () => () => {},
  } as unknown as NonNullable<Window['daru']>;
  // A different window chose ChatGPT while the chat was unmounted.
  localStorage.setItem('daru.agent.choice', JSON.stringify({provider: 'chatgpt', model: 'fixture'}));
  const props = {items: [], fullPage: true, onClose() {}, save: async () => { writes++; return true; }};
  const ui = render(React.createElement(ChatPanel, props));
  try {
    const input = ui.getByLabelText('다루에게 말하기') as HTMLTextAreaElement;
    const retry = await ui.findByRole('button', {name: '다시 확인'});
    const value = '내일 오후 3시 점검';
    fireEvent.change(input, {target: {value}});
    await act(async () => { fireEvent.keyDown(input, {key: 'Enter'}); });
    assert.equal(input.value, value);
    assert.equal((ui.getByRole('button', {name: '보내기'}) as HTMLButtonElement).disabled, true);
    assert.equal(store.loadChat().length, 0);
    assert.equal(writes, 0);
    connected = true;
    fireEvent.click(retry);
    await ui.findByRole('button', {name: '대화 모델: 테스트 모델'});
    assert.deepEqual(calls, []);
    fireEvent.keyDown(input, {key: 'Enter'});
    await ui.findByText('확인했어요.');
    assert.deepEqual(calls, ['chatgpt:fixture']);
    assert.equal(writes, 0);
  } finally {
    cleanup();
    delete window.daru;
    setChoice({provider: 'local', model: ''});
  }
});
