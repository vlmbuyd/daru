import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {blank, today, type Item} from '../src/domain';
import type {CalendarAccount} from '../src/storage';

const dom = new JSDOM('<body></body>', {url: 'https://settings.invalid', pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage,
  HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, StorageEvent: dom.window.StorageEvent});

const disconnected: CalendarAccount = {connected: false, configured: false, writable: false, pending: false, macAvailable: true};
test('services expand independently, only explicit actions read and save selected events', async t => {
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup} = await import('@testing-library/react');
  t.after(cleanup);
  const {SettingsView} = await import('../src/components/SettingsView');
  let requested = 0, reads = 0, checks = 0, instructions = 0;
  let account = disconnected;
  const saves: Item[][] = [];
  const events = ['팀 회의', '다음 주 계획'].map((title, i) => ({...blank(today(), '10:00'), title,
    google: {id: String(i), account: 'mac-calendar', etag: 'v1', readOnly: true}}));
  window.daru = {
    calendarStatus: async () => { checks++; return account; },
    macCalendars: async () => {
      requested++;
      return [{id: 'work', source: 'Google', title: '업무'}, {id: 'private', source: 'iCloud', title: '개인'}];
    },
    selectMacCalendars: async (ids: string[]) => {
      assert.deepEqual(ids, ['work']);
      return account = {...disconnected, connected: true, account: 'mac-calendar', method: 'mac', macSelection: ids};
    },
    calendarList: async () => { reads++; return events; },
    disconnectCalendar: async () => account = disconnected,
    mcpInfo: async () => { instructions++; },
    inspectConnection: async () => {},
  } as unknown as Window['daru'];
  const ui = render(React.createElement(SettingsView, {
    tab: 'connections', model: {}, items: [], onSave: async (next: Item[]) => { saves.push(next); return true; },
  } as unknown as import('react').ComponentProps<typeof SettingsView>));
  assert.equal(ui.container.querySelectorAll('.connection-service').length, 3);
  assert.equal(checks + requested + instructions, 0);
  fireEvent.click(ui.getByText('Google 캘린더'));
  const select = await ui.findByRole('button', {name: '캘린더 선택'});
  assert.equal(checks, 1);
  assert.equal(requested, 0);
  assert.doesNotMatch(ui.container.textContent ?? '', /JSON|파일 선택|Google 계정 연결/);
  fireEvent.click(select);
  const box = await ui.findByRole('checkbox', {name: /업무.*Google/});
  assert.equal(ui.getAllByRole('checkbox', {checked: false}).length, 2);
  assert.equal((ui.getByRole('button', {name: '캘린더 0개 연결'}) as HTMLButtonElement).disabled, true);
  fireEvent.click(box);
  fireEvent.click(ui.getByRole('button', {name: '캘린더 1개 연결'}));
  const preview = await ui.findByRole('button', {name: '일정 미리 보기'});
  assert.equal(reads, 0);
  assert.equal(ui.queryByRole('button', {name: /Google로 보내기/}), null);
  fireEvent.click(preview);
  const team = await ui.findByRole('checkbox', {name: /팀 회의/});
  assert.equal(reads, 1);
  assert.equal(saves.length, 0);
  fireEvent.click(team);
  fireEvent.click(ui.getByRole('button', {name: '선택한 일정 1개 반영'}));
  await ui.findByText(/1개를 플롭에 반영/);
  assert.deepEqual(saves[0].map(item => item.title), ['팀 회의']);
  fireEvent.click(ui.getByRole('button', {name: '캘린더 변경'}));
  await ui.findByRole('checkbox', {name: /업무/, checked: true});
  fireEvent.click(ui.getByRole('button', {name: '취소'}));
  fireEvent.click(ui.getByRole('button', {name: '연결 해제'}));
  await ui.findByText(/접근 권한은 시스템 설정/);
  assert.equal(saves.length, 1);
  assert.equal(requested, 2);
  assert.equal(instructions, 0);
  fireEvent.click(ui.getByText('다른 캘린더'));
  await ui.findByLabelText('캘린더 연결 주소');
  fireEvent.click(ui.getByText('Claude와 다른 앱'));
  await waitFor(() => assert.equal(instructions, 1));
});

test('permission denial, empty choices and retry keep Google direct login optional', async t => {
  const React = await import('react');
  const {render, fireEvent, cleanup} = await import('@testing-library/react');
  t.after(cleanup);
  const {GoogleCalendar} = await import('../src/components/GoogleCalendar');
  let attempts = 0;
  window.daru = {
    calendarStatus: async () => ({...disconnected, configured: true}),
    macCalendars: async () => {
      if (++attempts === 1) throw Error('Mac에서 전체 접근을 허용해 주세요.');
      return [];
    },
  } as unknown as Window['daru'];
  const ui = render(React.createElement(GoogleCalendar, {items: [], onSave: async () => false}));
  await ui.findByRole('button', {name: 'Google 계정 연결'});
  const select = ui.getByRole('button', {name: '캘린더 선택'});
  fireEvent.click(select);
  assert.match((await ui.findByRole('alert')).textContent ?? '', /전체 접근/);
  fireEvent.click(select);
  await ui.findByText(/동기화한 캘린더가 아직 없어요/);
  assert.ok(ui.getByRole('button', {name: '목록 새로고침'}));
  fireEvent.click(ui.getByRole('button', {name: '취소'}));
  assert.ok(ui.getByRole('button', {name: 'Google 계정 연결'}));
});
