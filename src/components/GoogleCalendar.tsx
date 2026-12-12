import React, {useEffect, useMemo, useState} from 'react';
import {addDays, endTime, today, validDate, type Item} from '../domain';
import {byTime} from '../rules';
import {mergeGoogle, previewGoogle, type ImportRow} from '../googleCalendar';
import type {CalendarAccount, MacCalendarChoice} from '../storage';
import {Icon} from './Icon';

type Props = {items: Item[]; onSave: (next: Item[]) => Promise<boolean>};
type Preview = {originals: Item[]; rows: ImportRow[]};
const labels = {add: '추가', link: '같은 일정 연결', refresh: '연결 정보 갱신', replace: '원본 내용으로 변경'};
const timeLabel = (item: Item) => item.date + '  ' + (item.time ? item.time + '–' + endTime(item) : '종일');
const canImport = (row: ImportRow) => row.action !== 'ambiguous' && row.action !== 'unchanged';
const messageOf = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Google 캘린더에 연결할 수 없어요.';

export function GoogleCalendar({items, onSave}: Props) {
  const desktop = window.daru;
  const [account, setAccount] = useState<CalendarAccount>();
  const [choices, setChoices] = useState<MacCalendarChoice[]>();
  const [calendars, setCalendars] = useState(new Set<string>());
  const mac = account?.method === 'mac';
  const [readOnly, setReadOnly] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'import' | 'send'>('import');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(() => addDays(today(), 30));
  const [preview, setPreview] = useState<Preview>();
  const [selected, setSelected] = useState(new Set<string>());
  const [outgoing, setOutgoing] = useState<Item>();
  const [query, setQuery] = useState('');
  const pending = !!busy || !!account?.pending;

  useEffect(() => {
    if (!desktop?.calendarStatus) return;
    let live = true;
    let timer: number | undefined;
    const check = () => void desktop.calendarStatus().then(value => {
      if (!live) return;
      setAccount(value);
      if (value.pending) timer = window.setTimeout(check, 1000);
    }).catch(e => { if (live) setError(messageOf(e)); });
    check();
    return () => { live = false; window.clearTimeout(timer); };
  }, [desktop]);

  const candidates = useMemo(() => items.filter(x => x.kind !== 'note' && x.date && x.date >= from && x.date <= to
    && !x.google?.readOnly && (!x.google || x.google.account === account?.account)
    && x.title.toLowerCase().includes(query.trim().toLowerCase())).sort(byTime),
    [items, from, to, query, account?.account]);
  const invalid = !validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) >= 366 * 86400000;
  const stale = !!preview && preview.originals !== items;
  const rows = preview?.rows.filter(canImport) ?? [];
  const fresh = rows.filter(x => x.action === 'add');
  const chosen = rows.filter(r => selected.has(r.remote.id));
  const ambiguous = preview?.rows.filter(r => r.action === 'ambiguous').length ?? 0;

  function reset() {
    setPreview(undefined);
    setSelected(new Set());
    setOutgoing(undefined);
    setError('');
    setNotice('');
  }

  async function run(label: string, task: () => Promise<void>) {
    if (pending) return;
    setBusy(label);
    setError('');
    setNotice('');
    try { await task(); }
    catch (e) {
      setError(messageOf(e));
      try { if (desktop) setAccount(await desktop.calendarStatus()); } catch {}
    } finally { setBusy(''); }
  }

  if (!desktop?.calendarStatus) return <section aria-label="Google 캘린더">
    <p className="muted">Mac 앱에서 Google 캘린더를 연결할 수 있어요.</p>
  </section>;

  async function connect() {
    const next = await desktop!.connectCalendar(account?.connected ? false : readOnly);
    setAccount(next);
    reset();
    if (next.connected) setNotice('Google 기본 캘린더에 연결했어요.');
  }

  async function chooseMac() {
    reset();
    const options = await desktop!.macCalendars();
    setChoices(options);
    setCalendars(new Set(options.filter(x => account?.macSelection?.includes(x.id)).map(x => x.id)));
  }

  async function connectMac() {
    const next = await desktop!.selectMacCalendars([...calendars]);
    setAccount(next);
    setChoices(undefined);
    setMode('import');
    reset();
    setNotice('캘린더를 연결했어요. 기간을 정하고 가져올 일정을 골라 주세요.');
  }

  async function disconnect() {
    const next = await desktop!.disconnectCalendar();
    setAccount(next);
    setMode('import');
    reset();
    setNotice(mac ? '연결을 해제했어요. 가져온 일정은 남아요. Mac 접근 권한은 시스템 설정 → 개인정보 보호 및 보안 → 캘린더에서 끌 수 있어요.'
      : next.remoteRevoked === false
      ? '이 Mac에서 로그아웃했어요. Google 계정의 보안 설정에서도 플롭의 접근 권한을 해제해 주세요.'
      : 'Google 연결을 해제했어요. 이미 가져온 일정은 플롭에 보관해요.');
  }

  async function load() {
    reset();
    const remote = await desktop!.calendarList(from, to);
    if (remote.some(x => x.google?.account !== account?.account)) throw Error('연결한 계정이 달라졌어요. 다시 불러와 주세요.');
    setPreview({originals: items, rows: previewGoogle(items, remote)});
  }

  async function save() {
    if (!chosen.length || stale) return;
    if (!await onSave(mergeGoogle(items, chosen))) throw Error('저장하지 못했어요. 일정을 다시 불러와 주세요.');
    reset();
    setNotice('선택한 일정 ' + chosen.length + '개를 플롭에 반영했어요.');
  }

  async function send() {
    if (!outgoing || !candidates.includes(outgoing)) return;
    const sent = await desktop!.calendarSend(outgoing);
    const next = items.map(x => x.id === sent.id ? {...x, google: sent.google, updatedAt: new Date().toISOString()} : x);
    reset();
    if (!await onSave(next)) throw Error('Google에는 보냈어요. 플롭에 연결 정보를 저장하려면 일정을 다시 불러와 주세요.');
    setNotice(outgoing.google ? 'Google 캘린더에서 ‘' + outgoing.title + '’ 일정을 수정했어요.'
      : 'Google 캘린더에 ‘' + outgoing.title + '’ 일정을 추가했어요.');
  }

  const range = <div className="gc-range">
    <label>시작일<input type="date" required value={from} disabled={pending} onChange={e => { reset(); setFrom(e.target.value); }} /></label>
    <label>종료일<input type="date" required value={to} disabled={pending} onChange={e => { reset(); setTo(e.target.value); }} /></label>
    {mode === 'import' && <button type="button" className="ghost small" disabled={pending || invalid}
      onClick={() => void run('일정을 불러오고 있어요.', load)}>일정 미리 보기</button>}
    {invalid && <p className="error-text" role="alert">시작일부터 366일 이내로 기간을 정해 주세요.</p>}
  </div>;

  const setup = <details className="gc-setup">
    <summary>Mac에 Google 캘린더가 안 보이나요?</summary>
    <ol>
      <li>Mac 캘린더 앱에서 ‘캘린더 → 설정 → 계정’을 열어 주세요.</li>
      <li>‘+’를 누르고 Google 계정에 로그인한 뒤 캘린더를 켜 주세요.</li>
      <li>Mac 캘린더 앱에 일정이 보이면 플롭에서 캘린더 목록을 다시 확인해 주세요.</li>
    </ol>
  </details>;
  const showCalendars = (label: string) => <button type="button" className="primary small" disabled={pending}
    onClick={() => void run('Mac에서 캘린더 목록을 확인하고 있어요.', chooseMac)}><Icon name="calendar" size={15} />{label}</button>;

  return <section className="gc" aria-label="Google 캘린더">
    {choices ? <>
      {choices.length ? <>
        <p className="muted">Mac에 연결한 계정이 함께 표시돼요. 계정 이름을 확인하고 Google 캘린더를 골라 주세요.</p>
        <ul className="gc-list gc-choices">{choices.map(option => <li key={option.id}>
          <label><input type="checkbox" checked={calendars.has(option.id)} disabled={pending} onChange={e => {
            const next = new Set(calendars);
            if (e.target.checked) next.add(option.id); else next.delete(option.id);
            setCalendars(next);
          }} /><span>{option.title}<small>{option.source}</small></span></label>
        </li>)}</ul>
      </> : <p>Mac에 동기화한 캘린더가 아직 없어요.</p>}
      {setup}
      <div className="row">
        {!!choices.length && <button type="button" className="primary small" disabled={pending || !calendars.size}
          onClick={() => void run('선택한 캘린더를 연결하고 있어요.', connectMac)}>캘린더 {calendars.size}개 연결</button>}
        <button type="button" className="ghost small" disabled={pending} onClick={() => void run('목록을 확인하고 있어요.', chooseMac)}>목록 새로고침</button>
        <button type="button" className="ghost small" disabled={pending} onClick={() => { setChoices(undefined); reset(); }}>취소</button>
      </div>
    </> : account?.connected ? <>
      <div className="account-card">
        <span className="account-dot is-on" aria-hidden="true" />
        <div><strong>{mac ? 'Mac 캘린더 ' + account.macSelection?.length + '개 연결됨' : account.account}</strong><p className="muted">{account.writable ? '가져오기와 보내기' : '가져오기만 허용'}</p></div>
        {mac && <button type="button" className="ghost small" disabled={pending} onClick={() => void run('목록을 확인하고 있어요.', chooseMac)}>캘린더 변경</button>}
        <button type="button" className="ghost small" disabled={pending} onClick={() => void run('연결을 해제하고 있어요.', disconnect)}>연결 해제</button>
      </div>
      {!mac && <div className="seg-group" role="group" aria-label="Google 캘린더 작업">
        {(['import', 'send'] as const).map(key => <button key={key} type="button" disabled={pending} aria-pressed={mode === key}
          onClick={() => { reset(); setMode(key); }}>{key === 'import' ? '플롭로 가져오기' : 'Google로 보내기'}</button>)}
      </div>}
      {mode === 'import' ? <>
        <p className="muted">{mac ? '미리 보고 체크한 일정만 플롭에 복사해요. 원본이 바뀌면 다시 가져와 주세요.' : '기본 캘린더에서 선택한 일정만 가져와요. Google에서 삭제해도 플롭에 저장한 일정은 유지돼요.'}</p>
        {range}
        {stale && <p role="alert" className="error-text">플롭에서 일정이 바뀌었어요. ‘일정 미리 보기’를 다시 눌러 주세요.</p>}
        {preview && !stale && <>
          {!preview.rows.length && <p>해당 기간에 일정이 없어요.</p>}
          {!!preview.rows.length && !rows.length && !ambiguous && <p>모두 플롭에 있는 일정이에요.</p>}
          {!!ambiguous && <p className="muted">플롭의 어느 일정과 연결할지 구분하기 어려운 일정 {ambiguous}개는 제외했어요.</p>}
          {!!rows.length && <div className="gc-preview">
            {!!fresh.length && <label className="gc-select"><input type="checkbox" disabled={pending}
              checked={fresh.every(r => selected.has(r.remote.id))} onChange={e => {
                const next = new Set(selected);
                for (const r of fresh) e.target.checked ? next.add(r.remote.id) : next.delete(r.remote.id);
                setSelected(next);
              }} />새 일정 {fresh.length}개 모두 선택</label>}
            <ul className="gc-list">{rows.map(({remote, local, action}) =>
              <li key={remote.id}><label>
                <input type="checkbox" disabled={pending} checked={selected.has(remote.id)} onChange={e => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(remote.id); else next.delete(remote.id);
                  setSelected(next);
                }} />
                <span>{remote.title}<small>{timeLabel(remote)}</small>
                  {action === 'replace' && local && <small className="gc-old">변경 전  {local.title}  {timeLabel(local)}</small>}
                </span>
                {action !== 'unchanged' && action !== 'ambiguous' && <em>{labels[action]}</em>}
              </label></li>)}</ul>
            <button type="button" className="primary small" disabled={!chosen.length || pending} onClick={() => void run('플롭에 저장하고 있어요.', save)}>
              선택한 일정 {chosen.length}개 반영
            </button>
          </div>}
        </>}
      </> : !account.writable ? <>
        <p className="muted">Google 기본 캘린더에 일정을 추가하거나 수정하려면 Google에서 수정 권한을 허용해 주세요.</p>
        <button type="button" className="ghost small" disabled={pending} onClick={() => void run('Google 로그인을 기다리고 있어요.', connect)}>수정 권한으로 연결</button>
      </> : <>
        <p className="muted">선택한 일정의 제목과 날짜, 시간을 Google 기본 캘린더에 보내요. 초대받았거나 여러 날에 걸친 일정과 반복 일정은 Google에서 직접 수정해 주세요.</p>
        {range}
        {!invalid && <div className="gc-preview">
          <input type="search" placeholder="보낼 일정 검색" aria-label="보낼 일정 검색" value={query} disabled={pending}
            onChange={e => { reset(); setQuery(e.target.value); }} />
          {!candidates.length && <p className="muted">보낼 수 있는 일정이 없어요.</p>}
          <ul className="gc-list">{candidates.map(x => <li key={x.id}><label>
            <input type="radio" name="google-outgoing" checked={outgoing === x} disabled={pending} onChange={() => { reset(); setOutgoing(x); }} />
            <span>{x.title}<small>{timeLabel(x)}</small></span>
            <em>{x.google ? '기존 일정 수정' : '새 일정 추가'}</em>
          </label></li>)}</ul>
          {!!candidates.length && <button type="button" className="primary small" disabled={pending || !outgoing || !candidates.includes(outgoing)}
            onClick={() => void run('Google 캘린더에 보내고 있어요.', send)}>{outgoing?.google ? 'Google 일정 수정' : 'Google 일정 추가'}</button>}
        </div>}
      </>}
    </> : account && <>
      {account.macAvailable ? <>
        <div className="setting-row">
          <div><strong>Mac에 동기화한 일정 가져오기</strong>
            <p className="muted">macOS에서 ‘전체 접근’을 허용해 주세요. 플롭은 선택한 캘린더의 일정만 읽고 원본을 수정하지 않아요.</p>
          </div>
          {showCalendars('캘린더 선택')}
        </div>
        {setup}
      </> : !account.configured && <p className="muted">Mac에 설치한 플롭 앱에서 캘린더를 연결할 수 있어요. 최신 버전을 설치한 뒤 다시 열어 주세요.</p>}
      {account.configured && <>
      <div className="setting-row">
        <div><strong>Google에 직접 로그인</strong>
          <p className="muted">{readOnly ? 'Google에서 고른 일정만 플롭에 가져와요.' : '플롭에서 고른 일정을 Google에 추가하거나 수정할 수도 있어요.'}</p>
        </div>
        <button className="primary small" type="button" disabled={pending || !account} onClick={() => void run('Google 연결을 기다리고 있어요.', connect)}>
          <Icon name="calendar" size={15} /> Google 계정 연결
        </button>
      </div>
      <div className="seg-group" role="group" aria-label="Google 캘린더 권한">
        <button type="button" aria-pressed={readOnly} disabled={pending} onClick={() => setReadOnly(true)}>가져오기만</button>
        <button type="button" aria-pressed={!readOnly} disabled={pending} onClick={() => setReadOnly(false)}>가져오기와 보내기</button>
      </div>
      </>}
    </>}
    {(pending || notice) && <p role="status">{busy || (account?.pending ? 'Google 연결을 확인하고 있어요.' : notice)}</p>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </section>;
}
