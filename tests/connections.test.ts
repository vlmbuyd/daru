import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import type {Item} from '../src/domain';

const {createConnections} = createRequire(import.meta.url)('../electron/connections.cjs');
const url = 'https://schedule.invalid/mcp';
const calendar = {
  name: 'list_events', annotations: {readOnlyHint: true},
  inputSchema: {type: 'object', properties: {from: {type: 'string'}, query: {type: 'string', 'x-mcp-header': 'search'}}},
};
const events = [
  {summary: '팀 회의', start: {dateTime: '2026-12-08T23:00:00Z'}, end: {dateTime: '2026-12-09T00:00:00Z'}},
  {title: '휴가', date: '2026-12-11'},
];
const server = {serverInfo: {name: 'Calendar'}, capabilities: {tools: {}}};

test('a user-selected calendar tool is rechecked on every read, with per-request metadata and bounded SSE', async () => {
  let enabled = true;
  const calls: string[] = [];
  const client = createConnections({request: async (address: string, init: RequestInit) => {
    assert.equal(address, url);
    assert.equal(init.redirect, 'error');
    const {id, method, params} = JSON.parse(String(init.body));
    const headers = new Headers(init.headers);
    assert.equal(headers.get('Mcp-Method'), method);
    assert.equal(headers.get('MCP-Protocol-Version'), '2026-07-28');
    assert.equal(params._meta['io.modelcontextprotocol/clientInfo'].name, 'daru');
    calls.push(method);
    const message = (result: unknown) => ({jsonrpc: '2.0', id, result});
    if (method === 'server/discover') return Response.json(message(server));
    if (method === 'tools/list' && !params.cursor) return Response.json(message({
      nextCursor: 'more', tools: [
        {...calendar, name: 'write_calendar'}, {...calendar, name: 'search_files'}, {...calendar, annotations: {}},
        {...calendar, name: 'calendar_search', annotations: {readOnlyHint: true, destructiveHint: true}},
      ],
    }));
    if (method === 'tools/list') return Response.json(message({tools: enabled ? [calendar] : []}));
    assert.equal(method, 'tools/call');
    assert.equal(headers.get('Mcp-Name'), calendar.name);
    assert.equal(headers.get('Mcp-Param-search'), '=?base64?' + Buffer.from('회의').toString('base64') + '?=');
    assert.deepEqual(params.arguments, {query: '회의'});
    const body = ':keep-alive\n\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\ndata: '
      + JSON.stringify(message({structuredContent: {events}})) + '\r\n\r\n';
    return new Response(body, {headers: {'Content-Type': 'text/event-stream'}});
  }});
  const info = await client.inspect(url);
  assert.equal(info.server, 'Calendar');
  assert.deepEqual(info.tools.map((t: typeof calendar) => t.name), [calendar.name]);
  assert.deepEqual(calls, ['server/discover', 'tools/list', 'tools/list']);
  assert.deepEqual(await client.read(url, calendar.name, {query: '회의'}), {events});
  await assert.rejects(client.read(url, calendar.name, {password: 'test'}), /조회 조건/);
  enabled = false;
  await assert.rejects(client.read(url, calendar.name, {}), /조회할 수 없어요/);
  assert.equal(calls.filter(x => x === 'tools/call').length, 1);
});

test('legacy calendar servers get one short session and return JSON wrapped in text', async () => {
  const methods: string[] = [];
  const client = createConnections({request: async (_address: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (init.method === 'DELETE') {
      assert.equal(headers.get('Mcp-Session-Id'), 'test');
      methods.push('close');
      return new Response(null, {status: 204});
    }
    const {id, method} = JSON.parse(String(init.body));
    methods.push(method);
    if (method === 'server/discover') return new Response('', {status: 400});
    if (method === 'initialize') return Response.json({jsonrpc: '2.0', id, result: {...server, protocolVersion: '2025-06-18'}},
      {headers: {'Mcp-Session-Id': 'test'}});
    assert.equal(headers.get('Mcp-Session-Id'), 'test');
    assert.equal(headers.get('MCP-Protocol-Version'), '2025-06-18');
    if (method === 'notifications/initialized') return new Response(null, {status: 202});
    const result = method === 'tools/list' ? {tools: [calendar]} : {content: [{type: 'text', text: JSON.stringify(events)}]};
    return Response.json({jsonrpc: '2.0', id, result});
  }});
  assert.deepEqual(await client.read(url, calendar.name, {}), events);
  assert.deepEqual(methods, ['server/discover', 'initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'close']);
});

test('invalid addresses and authentication failures never trigger a retry or an event read', async () => {
  let count = 0;
  const client = createConnections({request: async () => { count++; return new Response(null, {status: 401}); }});
  for (const invalid of ['invalid', 'http://schedule.invalid', url + '?secret=value', url + '#data', 'https://id:pass@schedule.invalid'])
    await assert.rejects(client.inspect(invalid), /https/);
  assert.equal(count, 0);
  await assert.rejects(client.inspect(url), /로그인/);
  assert.equal(count, 1);
});

test('preview uses Seoul time, excludes existing events and only saves the selected row on demand', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://app.invalid'});
  Object.assign(globalThis, {window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, HTMLElement: dom.window.HTMLElement});
  const React = await import('react');
  const {render, fireEvent, waitFor, cleanup} = await import('@testing-library/react');
  const {RemoteCalendar, previewEvents} = await import('../src/components/RemoteCalendar');
  const {rows, invalid} = previewEvents({events: [...events, events[1], {date: '2026-02-31', title: '잘못된 날짜'}]}, 'Calendar');
  assert.deepEqual(rows.map(x => [x.title, x.date, x.time]), [['팀 회의', '2026-12-09', '08:00'], ['휴가', '2026-12-11', '']]);
  assert.equal(invalid, 1);
  let read = 0;
  Object.assign(window, {daru: {
    inspectConnection: async () => ({server: 'Calendar', tools: [calendar]}),
    readConnection: async () => { read++; return {items: events}; },
  }});
  const saves: Item[][] = [];
  const props = {items: [rows[0]], onSave: async (next: Item[]) => {saves.push(next); return true;}};
  const ui = render(React.createElement(RemoteCalendar, props));
  try {
    fireEvent.change(ui.getByLabelText('캘린더 연결 주소'), {target: {value: url}});
    fireEvent.click(ui.getByRole('button', {name: '연결'}));
    await waitFor(() => assert.ok(ui.getByText('Calendar')));
    assert.equal(read, 0);
    fireEvent.click(ui.getByRole('button', {name: '일정 미리 보기'}));
    await waitFor(() => assert.ok(ui.getByText(/이미 있는 일정 1개/)));
    assert.equal(saves.length, 0);
    fireEvent.click(ui.getByRole('checkbox', {name: /휴가/}));
    fireEvent.click(ui.getByRole('button', {name: '선택한 일정 1개 추가'}));
    await waitFor(() => assert.equal(saves.length, 1));
    assert.deepEqual(saves[0].map(x => x.title), ['팀 회의', '휴가']);
    ui.rerender(React.createElement(RemoteCalendar, {...props, items: saves[0]}));
    assert.equal(ui.queryByRole('checkbox', {name: /휴가/}), null);
    fireEvent.click(ui.getByRole('button', {name: '연결 해제'}));
    await waitFor(() => assert.ok(ui.getByLabelText('캘린더 연결 주소')));
    assert.equal(localStorage.length, 0);
  } finally {
    cleanup();
    dom.window.close();
  }
});
