import {workspaceStorage as localStorage} from '../workspaceStorage';
import React, {useMemo, useState} from 'react';
import {Select} from './Select';
import {addDays, blank, clock, endTime, minutes, nowMinutes, today, validDate, type Item} from '../domain';
import {byTime, classify} from '../rules';

import type {ConnectionInfo} from '../storage';

type Tool = ConnectionInfo['tools'][number];
type Connection = {url: string; server: string; tools: Tool[]; selected: string};
type Props = {items: Item[]; onSave: (next: Item[]) => Promise<boolean>};
type Field = {type?: string; title?: string; format?: string; enum?: (string | number)[]};
type Fields = Record<string, Field>;
const key = 'daru.remote.calendar.v1';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function load(): Connection | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof value?.url === 'string' && typeof value.server === 'string' && Array.isArray(value.tools) &&
      value.tools.every((t: Tool) => t && typeof t.name === 'string' && object(t.inputSchema))) return value;
  } catch { /* Allow reconnecting when the saved entry cannot be read. */ }
  return null;
}

function dateTime(raw: unknown) {
  const value = object(raw) ? raw.dateTime ?? raw.date : raw;
  if (typeof value !== 'string' || !validDate(value.slice(0, 10))) return;
  if (value.length === 10) return {date: value, time: ''};
  if (!/^\d{4}-\d\d-\d\d[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(value)) return;
  const zoned = /Z$|[+-]\d\d:\d\d$/.test(value);
  if (!zoned && object(raw) && raw.timeZone && raw.timeZone !== 'Asia/Seoul') return;
  const at = new Date(zoned ? value : value + '+09:00');
  if (!Number.isFinite(at.valueOf())) return;
  return {date: today(at), time: clock(nowMinutes(at))};
}

function eventOf(row: unknown, server: string): Item | undefined {
  if (!object(row) || row.status === 'cancelled' || row.cancelled) return;
  const title = row.title ?? row.summary ?? row.subject ?? row.name;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 2000) return;
  const scheduled = row.date && row.time ? String(row.date) + 'T' + String(row.time) : row.date;
  const start = dateTime(row.start ?? row.startTime ?? row.start_time ?? scheduled);
  if (!start) return;
  const rawEnd = row.end ?? row.endTime ?? row.end_time;
  const end = dateTime(rawEnd);
  if (rawEnd && !end) return;
  // Do not shorten an overnight appointment or guess a time zone.
  let duration = 60;
  if (start.time) {
    if (end) {
      if (!end.time) return;
      const midnight = end.time === '00:00' && end.date === addDays(start.date, 1);
      if (!midnight && end.date !== start.date) return;
      duration = (midnight ? 1440 : minutes(end.time)) - minutes(start.time);
    } else duration = Number(row.duration ?? row.durationMinutes ?? 60);
    if (!Number.isInteger(duration) || duration < 15 || minutes(start.time) + duration > 1440) return;
  } else if (end && (end.time || end.date !== addDays(start.date, 1))) return;
  return {...blank(start.date, start.time), kind: 'event', title: title.trim(), duration, source: server, list: server};
}

const signature = (x: Item) => JSON.stringify([x.date, x.time, x.title.trim()]);

export function previewEvents(value: unknown, server: string) {
  const data = object(value) ? value.items ?? value.events ?? value.results ?? value.value ?? value.data ?? value : value;
  const rows = Array.isArray(data) ? data : [data];
  if (rows.length > 2000) throw Error('일정이 너무 많아요. 조회 기간을 줄여 주세요.');
  const unique = new Map<string, Item>();
  let invalid = 0;
  for (const row of rows) {
    const item = eventOf(row, server);
    if (item) unique.set(signature(item), item);
    else invalid++;
  }
  return {rows: [...unique.values()].sort(byTime), invalid};
}

function inputFields(tool?: Tool) {
  const schema = tool?.inputSchema as {properties?: Fields; required?: string[]} | undefined;
  const props = Object.entries(schema?.properties ?? {}).filter(([, field]) => object(field));
  const required = Array.isArray(schema?.required) ? schema.required : [];
  return props.map(([name, field]) => {
    const normalized = name.toLowerCase().replace(/_/g, '');
    const from = /^(from|start|startdate|starttime|timemin|startdatetime)$/.test(normalized);
    const to = /^(to|end|enddate|endtime|timemax|enddatetime)$/.test(normalized);
    const datetime = field.format === 'date-time' || ['timemin','timemax','startdatetime','enddatetime','starttime','endtime'].includes(normalized);
    const labels: Record<string, string> = {calendarid: '캘린더 ID', limit: '최대 개수', maxresults: '최대 개수', q: '검색어', search: '검색어', query: '검색어', timezone: '시간대'};
    const label = from ? '시작일' : to ? '종료일' : labels[normalized] || (typeof field.title === 'string' ? field.title : name);
    const type = from || to || field.format === 'date' ? 'date' : ['integer','number'].includes(field.type ?? '') ? 'number' : 'text';
    const options = field.type === 'boolean' ? ['true', 'false'] : Array.isArray(field.enum) ? field.enum.map(String) : [];
    return {name, label, type, options, required: required.includes(name), datetime, to,
      boolean: field.type === 'boolean', initial: from ? today() : to ? addDays(today(), 6) : ''};
  });
}

function toolLabel(name: string) {
  if (/search|find/i.test(name)) return '일정 검색';
  if (/agenda|schedule|list/i.test(name)) return '일정 목록';
  if (/get|read/i.test(name)) return '일정 조회';
  return '캘린더 조회';
}

/** The server receives only the filters entered here. Import is a separate local save. */
export function RemoteCalendar({items, onSave}: Props) {
  const desktop = window.daru;
  const [connection, setConnection] = useState(load);
  const [url, setUrl] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ReturnType<typeof previewEvents>>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const tool = connection?.tools.find(t => t.name === connection.selected);
  const fields = useMemo(() => inputFields(tool), [tool]);
  const known = new Set(items.map(signature));
  const fresh = preview?.rows.filter(x => !known.has(signature(x))) ?? [];
  const selected = fresh.filter(x => chosen.includes(x.id));

  function reset() {
    setPreview(undefined);
    setChosen([]);
    setNotice('');
    setError('');
  }
  function remember(next: Connection | null) {
    reset();
    setFilters({});
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      setConnection(next);
      setUrl('');
    } catch { setError('이 기기에 연결 정보를 저장할 수 없어요. 저장 공간을 확인해 주세요.'); }
  }
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setNotice('');
    setError('');
    try { await action(); }
    catch (e) {
      const message = (e as Error).message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
      setError(message || '연결을 확인한 뒤 다시 시도해 주세요.');
    } finally { setBusy(''); }
  }
  async function connect() {
    if (!desktop) return;
    const address = url.trim();
    const result = await desktop.inspectConnection(address);
    if (!result.tools.length) throw Error('일정을 조회할 수 있는 기능을 찾지 못했어요. 캘린더 앱에서 연결 주소를 확인해 주세요.');
    remember({...result, url: address, selected: result.tools.length === 1 ? result.tools[0].name : ''});
  }
  async function check() {
    if (!desktop || !connection || !tool) return;
    reset();
    const args: Record<string, string | number | boolean> = {};
    for (const f of fields) {
      const value = (filters[f.name] ?? f.initial).trim();
      if (!value) continue;
      if (f.type === 'number') args[f.name] = Number(value);
      else if (f.boolean) args[f.name] = value === 'true';
      else if (f.datetime && f.type === 'date') args[f.name] = (f.to ? addDays(value, 1) : value) + 'T00:00:00+09:00';
      else args[f.name] = value;
    }
    const result = await desktop.readConnection(connection.url, tool.name, args);
    setPreview(previewEvents(result, connection.server));
  }
  async function add() {
    if (!selected.length) return;
    const additions = selected.map(x => ({...x, category: classify(x.title, items), updatedAt: new Date().toISOString()}));
    if (!await onSave([...items, ...additions])) throw Error('저장하지 못했어요. 선택한 일정을 확인하고 다시 시도해 주세요.');
    setChosen([]);
    setNotice('일정 ' + additions.length + '개를 플롭에 추가했어요.');
  }

  return <section className="remote-calendar" aria-label="다른 캘린더 연결">
    {!desktop?.inspectConnection ? <p className="muted">Mac 앱에서 다른 캘린더를 연결할 수 있어요.</p> : !connection ? <>
      <p className="muted">캘린더 앱에서 제공하는 조회용 주소를 붙여 넣으세요. 로그인 없이 일정을 읽을 수 있는 주소만 지원해요.</p>
      <form className="remote-address" onSubmit={e => { e.preventDefault(); void run('연결 확인 중', connect); }}>
        <input type="url" required autoComplete="off" aria-label="캘린더 연결 주소" placeholder="https://…" value={url} disabled={!!busy}
          onChange={e => { setUrl(e.target.value); setError(''); }} />
        <button type="submit" className="ghost small" disabled={!!busy || !url.trim()}>연결</button>
      </form>
      <details><summary>어떤 주소를 사용하나요?</summary>
        <p className="muted">캘린더 앱의 연결 설정에서 일정 조회용 서버 주소를 복사하세요. https://로 시작하고 읽기 전용 조회를 지원하는 주소가 필요해요.</p>
      </details>
    </> : <>
      <div className="account-card"><span className="account-dot is-on" /><div><strong>{connection.server}</strong>
        <p className="muted">{connection.url}</p></div>
        <button className="ghost small" type="button" disabled={!!busy} onClick={() => remember(null)}>연결 해제</button>
      </div>
      <form className="remote-query" onSubmit={e => { e.preventDefault(); void run('일정 조회 중', check); }}>
        {connection.tools.length > 1 && <label>조회 방법
          <Select required value={connection.selected} disabled={!!busy} onChange={e => remember({...connection, selected: e.target.value})}>
            <option value="">선택하세요</option>
            {connection.tools.map(t => <option key={t.name} value={t.name}>{t.description || toolLabel(t.name)}</option>)}
          </Select>
        </label>}
        {tool && <>
          <details><summary>연결한 앱에서 사용하는 기능</summary><p>{tool.name}</p><p className="muted">{tool.description}</p></details>
          <div className="remote-fields">{fields.map(f => {
            const attrs = {required: f.required, disabled: !!busy, value: filters[f.name] ?? f.initial,
              onChange: (e: {target: {value: string}}) => {
                reset(); setFilters({...filters, [f.name]: e.target.value});
              }};
            return <label key={f.name}>{f.label}{f.required && ' (필수)'}
              {f.options.length ? <Select {...attrs}>
                <option value="">선택하세요</option>
                {f.options.map(v => <option value={v} key={v}>{f.boolean ? v === 'true' ? '예' : '아니요' : v}</option>)}
              </Select> : <input {...attrs} type={f.type} autoComplete="off" maxLength={1000} />}
            </label>;
          })}</div>
          <button className="ghost small" type="submit" disabled={!!busy}>일정 미리 보기</button>
        </>}
      </form>
      {preview && <div className="remote-preview">
        {!preview.rows.length && !preview.invalid && <p>조회한 기간에 일정이 없어요.</p>}
        {!!preview.invalid && <p className="muted">날짜나 시간을 확인할 수 없거나 여러 날에 걸친 일정 등 {preview.invalid}개를 제외했어요.</p>}
        {preview.rows.length > fresh.length && <p className="muted">플롭에 이미 있는 일정 {preview.rows.length - fresh.length}개를 제외했어요.</p>}
        {!!fresh.length && <>
          <label><input type="checkbox" disabled={!!busy} checked={selected.length === fresh.length}
            onChange={e => setChosen(e.target.checked ? fresh.map(x => x.id) : [])} />전체 선택</label>
          <ul>{fresh.map(x => <li key={x.id}><label>
            <input type="checkbox" disabled={!!busy} checked={chosen.includes(x.id)} onChange={e =>
              setChosen(e.target.checked ? [...chosen, x.id] : chosen.filter(id => id !== x.id))} />
            <span>{x.title}<small>{x.date} {x.time ? x.time + '–' + endTime(x) : '종일'}</small></span>
          </label></li>)}</ul>
          <button type="button" className="primary small" onClick={() => void run('일정 저장 중', add)}
            disabled={!!busy || !selected.length}>선택한 일정 {selected.length}개 추가</button>
        </>}
      </div>}
    </>}
    {(busy || notice) && <p role="status">{busy || notice}</p>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </section>;
}
