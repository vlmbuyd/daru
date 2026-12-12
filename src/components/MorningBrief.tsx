import React, {useEffect, useMemo, useRef, useState} from 'react';
import {addDays, categories, categoryKey, categoryLabel, clock, colorOf, deadlineTime, endTime, isDue, longDate, minutes, nowMinutes, today,
  type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {hasSleepRecord, isNightSleep, routineIcon, sleepReply} from '../daily';
import {displayName, type Profile} from '../profile';
import {byTime, urgency} from '../rules';
import {MorningSettings} from './RoutinesView';
import type {Prefs} from '../prefs';
import {autoPlace, morningConflicts, morningEntry, reservations, titleKey, type MorningProposal} from '../morningPlan';
import {useImeEnter} from '../useImeEnter';
import {Mascot} from './Mascot';
import {Icon} from './Icon';
import {isBirthday, birthdaysNear} from '../birthdays';

type Props = {
  items: Item[]; profile: Profile; day: string; onClose: () => void;
  initialPlan?: boolean; morningSettings?: Prefs['morning']; onMorningChange?: (value: Prefs['morning']) => void;
  palette?: CategoryColors; categoryLabels?: CategoryLabels;
  onSave: (before: Item[], next: Item[]) => Promise<boolean>;
};
const stages = ['오늘 일정', '오늘 계획'];
const HOUR = 56;
const PER_MINUTE = HOUR / 60;
const quarter = (m: number) => Math.ceil(m / 15) * 15;
/** The sleep bar runs from 18:00 yesterday (0) to 14:00 today (1200), in minutes. */
const SLEEP_SPAN = 1200;
const toBar = (time: string) => { const m = minutes(time); return m >= 1080 ? m - 1080 : m + 360; };
const fromBar = (offset: number) => clock((offset + 1080) % 1440);
const span = (length: number) => {
  const h = Math.floor(length / 60), m = length % 60;
  return (h ? h + '시간' : '') + (h && m ? ' ' : '') + (m ? m + '분' : '');
};

function wakeRecord(items: Item[], day: string) {
  if (!hasSleepRecord(items, day)) return '';
  const last = items.find(x => x.done && isNightSleep(x) && x.sleepWakeDate === day)
    ?? items.find(x => x.done && isNightSleep(x) && x.date === day && x.time < '12:00');
  return last ? clock((minutes(last.time) + last.duration) % 1440) : '';
}

/** Bed and wake on one bar: drag either end. Arrow keys move it 15 minutes. */
function SleepBar({bed, wake, latest, disabled, onChange}: {bed: number; wake: number; latest: number; disabled: boolean;
  onChange: (bed: number, wake: number) => void}) {
  const pct = (v: number) => v / SLEEP_SPAN * 100 + '%';
  return <div className={'sleep-bar' + (disabled ? ' is-off' : '')}>
    <div className="sleep-track" aria-hidden="true">
      <i className="sleep-fill" style={{left: pct(bed), width: `calc(${pct(wake)} - ${pct(bed)})`}} />
      <i className="sleep-now" style={{left: pct(latest)}} />
    </div>
    <input type="range" aria-label="취침" min={0} max={SLEEP_SPAN} step={15} value={bed} disabled={disabled}
      aria-valuetext={fromBar(bed)} onChange={e => onChange(Math.min(Number(e.target.value), wake - 30), wake)} />
    <input type="range" aria-label="기상" min={0} max={SLEEP_SPAN} step={15} value={wake} disabled={disabled}
      aria-valuetext={fromBar(wake)} onChange={e => onChange(bed, Math.max(bed + 30, Math.min(latest, Number(e.target.value))))} />
    <div className="sleep-scale" aria-hidden="true">{['18시', '21시', '자정', '3시', '6시', '9시', '12시'].map(t => <span key={t}>{t}</span>)}</div>
  </div>;
}

export function MorningBrief({items, profile, day, onClose, onSave, palette = categories, categoryLabels = {}, initialPlan = false, morningSettings, onMorningChange}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(initialPlan ? 1 : 0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickQuery, setPickQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [rows, setRows] = useState<MorningProposal[]>(() => initialPlan ? items.filter(x => !x.done && !x.google?.readOnly && !x.routine && !routineIcon(x) && x.date === day && x.kind === 'task' && !x.time).map(before => ({before, item: {...before}, notBefore: quarter(nowMinutes())})) : []);
  const [freshDrop, setFreshDrop] = useState('');
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [moving, setMoving] = useState<{id: string; x: number; y: number; time?: string}>();
  const now = nowMinutes();
  const savedWake = wakeRecord(items, day);
  const latest = Math.min(SLEEP_SPAN, Math.floor((now + 360) / 15) * 15);
  const [sleep, setSleep] = useState(() => {
    const usual = profile.daily.slots.sleep;
    const wake = Math.min(latest, toBar(usual.end || '07:30'));
    return {on: !initialPlan, bed: Math.max(0, Math.min(wake - 30, toBar(usual.start || '00:00'))), wake};
  });
  const yesterday = addDays(day, -1);
  const open = birthdaysNear(items, day).filter(x => !x.done && !x.routine && !routineIcon(x));
  const scheduled = open.filter(x => x.date === day)
    .sort((a, b) => Number(isDue(b)) - Number(isDue(a)) ||
      (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00') || byTime(a, b));
  const missed = open.filter(x => (!x.date || x.date < day) && (x.kind === 'task' || x.kind === 'note')).sort((a,b) => urgency(b, day) - urgency(a, day));
  const due = scheduled.filter(isDue);
  const hour = now / 60;
  const greeting = hour < 12 ? '좋은 아침이에요' : hour < 18 ? '좋은 오후예요' : '좋은 저녁이에요';
  const notBefore = quarter(now);
  const from = Math.max(0, Math.min(Math.floor(now / 60), 20)) * 60;
  const replaced = useMemo(() => new Set(rows.flatMap(r => r.before ? [r.before.id] : [])), [rows]);
  const busy = useMemo(() => reservations(items, profile, day, replaced).filter(b => b.end > from), [items, profile, day, replaced, from]);
  const problems = useMemo(() => step === 1 ? morningConflicts(items, profile, day, rows) : [], [step, items, profile, day, rows]);
  const troubled = (r: MorningProposal) => problems.some(p => p.includes('‘' + r.item.title + '’'));
  const placed = rows.filter(r => r.item.time);
  const waiting = rows.filter(r => !r.item.time);

  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.setAttribute('open', '');
    return () => el.close?.();
  }, []);
  useEffect(() => {
    dialog.current?.querySelector<HTMLElement>('h2')?.focus({preventScroll: true});
    if (step !== 1) return;
    const first = rows.find(r => r.item.time);
    const target = first ? minutes(first.item.time) : notBefore;
    const scroller = dialog.current?.querySelector<HTMLElement>('.pl-day');
    if (scroller) scroller.scrollTop = Math.max(0, (target - from) * PER_MINUTE - 40);
    dialog.current?.querySelector<HTMLInputElement>('.pl-input input')?.focus({preventScroll: true});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const bounds = (item: Item) => ({notBefore, ...(item.dueTime ? {finishBy: minutes(item.dueTime)} : {})});

  function plan() {
    setError('');
    if (today() !== day) return setError('날짜가 바뀌었어요. 브리핑을 다시 열어 주세요.');
    const byId = new Map(items.map(x => [x.id, x]));
    setRows(current => {
      const kept = current.filter(r => !r.before || selected.includes(r.before.id));
      const have = new Set(kept.flatMap(r => r.before ? [r.before.id] : []));
      for (const id of selected) {
        const before = byId.get(id);
        if (!before || have.has(id)) continue;
        const item = {...before, kind: before.kind === 'note' ? 'task' as const : before.kind, date: day, time: before.date === day ? before.time : ''};
        kept.push({before, item, ...bounds(item)});
      }
      return kept;
    });
    setStep(1);
  }

  function add() {
    const text = draft.trim();
    if (!text) return;
    const p = morningEntry(text, items, day);
    if (typeof p === 'string') { setHint(p); return; }
    const name = titleKey(p.item.title);
    if (rows.some(r => titleKey(r.item.title) === name) ||
        items.some(x => x.date === day && x.kind !== 'note' && !replaced.has(x.id) && titleKey(x.title) === name)) {
      setHint(`‘${p.item.title}’은 오늘 일정에 이미 있어요.`);
      return;
    }
    setFreshDrop(p.item.id);
    setRows(list => [...list, {...p, ...bounds(p.item)}]);
    setDraft('');
    setHint(`‘${p.item.title}’을 ${categoryLabel(categoryKey(p.item.category, palette), categoryLabels)}로 담았어요.`);
    setError('');
  }
  const enter = useImeEnter(add);

  const update = (id: string, change: Partial<Item>) =>
    setRows(list => list.map(r => r.item.id === id ? {...r, item: {...r.item, ...change}} : r));
  const remove = (r: MorningProposal) => {
    setRows(list => list.filter(x => x.item.id !== r.item.id));
    if (r.before) setSelected(ids => ids.filter(id => id !== r.before!.id));
  };

  /** Where the pointer would drop a card on the day grid, snapped to 15 minutes. */
  function timeAt(x: number, y: number, grab: number, duration: number) {
    const g = grid.current?.getBoundingClientRect();
    if (!g || x < g.left || x > g.right || y < g.top || y > g.bottom) return undefined;
    const at = Math.round((from + (y - g.top) / PER_MINUTE - grab) / 15) * 15;
    return clock(Math.max(notBefore, Math.min(1440 - duration, at)));
  }

  function startMove(e: React.PointerEvent, r: MorningProposal) {
    if (e.button !== 0 || saving || (e.target as HTMLElement).closest('button,input')) return;
    const card = e.currentTarget.getBoundingClientRect();
    const grab = r.item.time && e.currentTarget.closest('.pl-grid') ? Math.max(0, (e.clientY - card.top) / PER_MINUTE) : 0;
    const sx = e.clientX, sy = e.clientY;
    let started = false;
    const move = (ev: PointerEvent) => {
      if (!started && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      started = true;
      setMoving({id: r.item.id, x: ev.clientX, y: ev.clientY, time: timeAt(ev.clientX, ev.clientY, grab, r.item.duration)});
    };
    const stop = (commit: boolean, ev?: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key, true);
      setMoving(undefined);
      if (!commit || !started || !ev) return;
      const time = timeAt(ev.clientX, ev.clientY, grab, r.item.duration);
      const t = tray.current?.getBoundingClientRect();
      const overTray = t && ev.clientX >= t.left && ev.clientX <= t.right && ev.clientY >= t.top && ev.clientY <= t.bottom;
      if (time) update(r.item.id, {time});
      else if (overTray) update(r.item.id, {time: ''});
    };
    const up = (ev: PointerEvent) => stop(true, ev);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(false); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key, true);
  }

  async function save() {
    if (saving) return;
    setError('');
    if (today() !== day) return setError('날짜가 바뀌었어요. 브리핑을 다시 열어 주세요.');
    let withSleep = items;
    if (!savedWake && sleep.on) {
      const answer = sleepReply('취침 ' + fromBar(sleep.bed) + ', 기상 ' + fromBar(sleep.wake), items, [], day);
      if (!answer?.next) return setError(answer?.text ?? '취침 시각과 기상 시각을 다시 확인해 주세요.');
      withSleep = answer.next;
    }
    if (!rows.length && withSleep === items) return setError('할 일을 하나 이상 담아 주세요.');
    const conflicts = morningConflicts(withSleep, profile, day, rows);
    if (conflicts.length) return setError(conflicts.join('\n'));
    const stamp = new Date().toISOString();
    const updates = new Map(rows.filter(r => r.before).map(r => [r.before!.id, {...r.item, updatedAt: stamp}]));
    const next = withSleep.map(x => updates.get(x.id) ?? x);
    for (const r of rows) if (!r.before) next.push({...r.item, updatedAt: stamp});
    setSaving(true);
    try {
      if (await onSave(items, next)) onClose();
      else setError('저장하지 못했어요. 일정에 바뀐 내용이 있는지 확인해 주세요.');
    } finally { setSaving(false); }
  }

  function row(x: Item) {
    const previous = !x.date || x.date < day;
    const editable = !x.google?.readOnly && (previous || (!x.time && (x.kind === 'task' || x.kind === 'note')));
    return <li key={x.id}>
      <label className={editable ? 'can-plan' : ''}>
        {editable ? <input type="checkbox" aria-label={x.title + ' 오늘 배치'} checked={selected.includes(x.id)}
          onChange={() => setSelected(ids => ids.includes(x.id) ? ids.filter(id => id !== x.id) : [...ids, x.id])} />
          : <Icon name={isBirthday(x) ? 'cake' : 'clock'} size={15} />}
        <span>{x.title}</span>
        {isDue(x) && <b>마감</b>}
        {deadlineTime(x) && <time>{deadlineTime(x)}</time>}
      </label>
    </li>;
  }

  const tone = (x: Item) => ({'--tone': colorOf(x, palette)} as React.CSSProperties);
  const category = (x: Item) => categoryLabel(categoryKey(x.category, palette), categoryLabels);
  const card = (r: MorningProposal) => {
    const {item} = r;
    return <li key={item.id} className={'pl-card' + (freshDrop === item.id ? ' plop-fresh' : '') + (troubled(r) ? ' is-trouble' : '') + (moving?.id === item.id ? ' is-moving' : '')}
      style={tone(item)} onPointerDown={e => startMove(e, r)} title="시간표로 끌어 놓으세요">
      <span className="pl-handle" aria-hidden="true" />
      <div className="pl-card-text">
        <strong>{item.title}</strong>
        <small>{category(item)}{item.dueTime && ' · ' + item.dueTime + ' 마감'}{r.before && r.before.date !== day && ' · ' + (r.before.date || '날짜 없음') + '에서'}</small>
        {r.reason && !item.time && <small className="pl-reason">{r.reason}</small>}
      </div>
      <div className="pl-length" role="group" aria-label={item.title + ' 걸리는 시간'}>
        <button type="button" aria-label={item.title + ' 15분 줄이기'} disabled={item.duration <= 15}
          onClick={() => update(item.id, {duration: item.duration - 15})}>−</button>
        <span>{span(item.duration)}</span>
        <button type="button" aria-label={item.title + ' 15분 늘리기'} disabled={item.duration >= 480}
          onClick={() => update(item.id, {duration: item.duration + 15})}>+</button>
      </div>
      <input type="time" className="pl-time" aria-label={item.title + ' 시작 시각'} value={item.time} step={900}
        onChange={e => update(item.id, {time: e.target.value})} />
      <button type="button" className="icon-button" aria-label={item.title + ' 빼기'} onClick={() => remove(r)}><Icon name="close" size={13} /></button>
    </li>;
  };
  const hours = Array.from({length: (1440 - from) / 60}, (_, i) => from / 60 + i);
  const block = (start: number, length: number) => ({top: (start - from) * PER_MINUTE, height: Math.max(14, length * PER_MINUTE - 2)});
  const moved = moving && rows.find(r => r.item.id === moving.id);

  return <dialog ref={dialog} className={'morning' + (step === 1 ? ' is-page' : '') + (moving ? ' is-dragging' : '')} role="dialog"
    aria-modal="true" aria-labelledby="morning-title"
    onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
    onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing && !moving) { e.preventDefault(); if (!saving) onClose(); } }}>
    <header>
      <span>{longDate(day)}</span>
      {morningSettings && <button type="button" className="link" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(v => !v)}>브리핑 시각</button>}
      <div className="morning-progress" aria-label={stages[step]}>{stages.map((s, i) => <i key={s} className={i <= step ? 'lit' : ''} />)}</div>
      <button type="button" className="icon-button" disabled={saving} aria-label="브리핑 닫기" onClick={onClose}><Icon name="close" size={17} /></button>
    </header>
    {settingsOpen && <div className="pl-settings"><MorningSettings compact morning={morningSettings} onMorningChange={onMorningChange} /></div>}
    {step === 0 ? <div className="morning-body">
      <div className="morning-intro">
        <div className="morning-face" aria-hidden="true"><i /><Mascot size={62} mood="happy" /></div>
        <div>
          <h2 id="morning-title" tabIndex={-1}>{displayName(profile.name) + greeting}</h2>
          <p>{due.length ? '오늘 마감인 일이 ' + due.length + '건 있어요.' :
            scheduled.length ? '오늘 남은 일정은 ' + scheduled.length + '개예요.' : '오늘은 아직 남은 일정이 없어요.'}</p>
        </div>
      </div>
      <section>
        <h3>오늘 일정 <span>{scheduled.length}</span></h3>
        {scheduled.length ? <ul>{scheduled.map(row)}</ul> : <p>다음 화면에서 새 일을 적을 수 있어요.</p>}
      </section>
      <section>
        <h3>아직 남은 일 <span>{missed.length}</span></h3>
        {missed.length ? <ul>{missed.map(row)}</ul> : <p>남겨 둔 할 일이나 메모가 없어요.</p>}
      </section>
      <p className="morning-hint">오늘 할 일만 고르세요. 다음 화면에서 시간표에 끌어 놓아요.</p>
    </div> : <div className="pl">
      <div className="pl-side">
        <div className="pl-title">
          <Mascot size={44} mood="happy" />
          <div>
            <h2 id="morning-title" tabIndex={-1}>오늘 무엇을 할까요?</h2>
            <p>적고 Enter를 누르면 분류해서 담아요. 담은 일을 시간표로 끌어 놓으세요.</p>
          </div>
        </div>
        <section className="pl-sleep" aria-label="어젯밤 잠">
          {savedWake ? <p>오늘 <strong>{savedWake}</strong>에 일어난 기록이 있어요.</p> : <>
            <div className="pl-sleep-head">
              <h3>어젯밤 잠</h3>
              {sleep.on ? <strong>{fromBar(sleep.bed)} → {fromBar(sleep.wake)} <small>{span(sleep.wake - sleep.bed)}</small></strong>
                : <small>기록하지 않아요</small>}
              <button type="button" className="link" aria-pressed={!sleep.on} onClick={() => setSleep(s => ({...s, on: !s.on}))}>
                {sleep.on ? '기록 안 함' : '기록하기'}</button>
            </div>
            <SleepBar bed={sleep.bed} wake={sleep.wake} latest={latest} disabled={!sleep.on}
              onChange={(bed, wake) => setSleep(s => ({...s, bed, wake}))} />
          </>}
        </section>
        <details className="pl-pool" open={initialPlan || undefined}>
          <summary>남은 일에서 가져오기 <span>{open.filter(x => !replaced.has(x.id) && !x.google?.readOnly && (x.kind === 'task' || x.kind === 'note')).length}</span></summary>
          <input aria-label="가져올 할 일 검색" placeholder="지난 할 일, 메모, 앞으로 할 일 검색" value={pickQuery} onChange={e => setPickQuery(e.target.value)} />
          <ul>{open.filter(x => !replaced.has(x.id) && !x.google?.readOnly && (x.kind === 'task' || x.kind === 'note') && x.title.includes(pickQuery)).sort((a,b) => urgency(b, day) - urgency(a, day)).map(x =>
            <li key={x.id}><span>{x.title}<small>{x.date || '날짜 없음'}{x.date > day && ' · 오늘로 옮겨요'}</small></span>
              <button type="button" className="ghost small" aria-label={x.title + ' 오늘에 담기'} onClick={() => {
                const item = {...x, kind: 'task' as const, date: day, time: x.date === day && x.time >= clock(notBefore) ? x.time : ''};
                setRows(rs => [...rs, {before:x, item, ...bounds(item)}]);
                setSelected(ids => [...ids,x.id]);
              }}>담기</button></li>)}</ul>
        </details>
        <p className="pl-advice">플롭라면 마감이 가까운 일부터 골라 빈 시간에 놓겠어요. 오늘 하기 어려운 일은 그대로 남겨 두어도 돼요.</p>
        <div className="pl-input">
          <Icon name="plus" size={16} />
          <input {...enter} value={draft} aria-label="할 일 담기" placeholder="예: 발표 자료 검토 45분, 오후 3시 팀 회의"
            onChange={e => { setDraft(e.target.value); setHint(''); }} />
        </div>
        {hint && <p className="pl-hint" role="status">{hint}</p>}
        <div className="pl-tray" ref={tray} aria-label="시간을 정할 일">
          <div className="pl-tray-head">
            <h3>시간 미정 <span>{waiting.length}</span></h3>
            {waiting.length > 0 && <button type="button" className="link" onClick={() => setRows(list => autoPlace(items, profile, day, now, list))}>
              <Icon name="spark" size={14} />빈 시간에 자동 배치</button>}
          </div>
          {waiting.length ? <ul>{waiting.map(card)}</ul> : <p className="pl-empty">{rows.length ? '모두 시간표에 놓았어요.' : '위에 적은 일이 여기에 쌓여요.'}</p>}
          {placed.length > 0 && <>
            <h3 className="pl-placed-head">시간표에 놓은 일 <span>{placed.length}</span></h3>
            <ul>{[...placed].sort((a, b) => byTime(a.item, b.item)).map(card)}</ul>
          </>}
        </div>
      </div>
      <div className="pl-day" aria-label="오늘 시간표">
        <div className="pl-grid" ref={grid} style={{height: (1440 - from) * PER_MINUTE}}>
          {hours.map(h => <div key={h} className="pl-hour" style={{top: (h * 60 - from) * PER_MINUTE}}><span>{clock(h * 60)}</span></div>)}
          {now > from && <div className="pl-past" style={{height: (notBefore - from) * PER_MINUTE}} aria-hidden="true" />}
          <div className="pl-now" style={{top: (now - from) * PER_MINUTE}} aria-hidden="true" />
          {busy.map((b, i) => <div key={i} className="pl-busy" style={block(Math.max(from, b.start), b.end - Math.max(from, b.start))}>
            <span>{b.title}</span><small>{clock(b.start % 1440)}–{clock(b.end % 1440)}</small>
          </div>)}
          {placed.map(r => <div key={r.item.id} className={'pl-block' + (troubled(r) ? ' is-trouble' : '') + (moving?.id === r.item.id ? ' is-moving' : '')}
            style={{...tone(r.item), ...block(minutes(r.item.time), r.item.duration)}} onPointerDown={e => startMove(e, r)}>
            <span>{r.item.title}</span><small>{r.item.time}–{endTime(r.item)}</small>
            <button type="button" className="pl-unplace" aria-label={r.item.title + ' 시간 미정으로'} onClick={() => update(r.item.id, {time: ''})}>
              <Icon name="close" size={11} /></button>
          </div>)}
          {moved && moving.time && <div className="pl-block is-preview" style={{...tone(moved.item), ...block(minutes(moving.time), moved.item.duration)}}>
            <span>{moved.item.title}</span><small>{moving.time}–{endTime({...moved.item, time: moving.time})}</small>
          </div>}
        </div>
      </div>
      {moved && <div className="pl-ghost" style={{...tone(moved.item), left: moving.x + 12, top: moving.y + 8}} aria-hidden="true">
        {moved.item.title}{moving.time && <small>{moving.time}</small>}</div>}
    </div>}
    {(error || (step === 1 && problems.length > 0)) && <p className="morning-error" role="alert">{error || problems.join('\n')}</p>}
    <footer>
      <button className="ghost" type="button" disabled={saving} onClick={() => { if (step) { setError(''); setStep(0); } else onClose(); }}>{step ? '이전' : '오늘은 건너뛰기'}</button>
      {step === 1 && <small className="pl-summary">{[placed.length ? `시간 정한 일 ${placed.length}개` : '',
        waiting.length ? `시간 미정 ${waiting.length}개는 오늘 할 일로 남아요` : ''].filter(Boolean).join(' · ')}</small>}
      <button className="primary" type="button" disabled={saving || (step === 1 && problems.length > 0)} onClick={() => step === 0 ? plan() : void save()}>
        {step === 0 ? '오늘 할 일 정리하기' : saving ? '저장 중…' : '시간표에 저장'}
        {step === 0 && <Icon name="arrow" size={17} />}
      </button>
    </footer>
  </dialog>;
}
