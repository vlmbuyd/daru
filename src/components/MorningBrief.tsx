import React, {useEffect, useRef, useState} from 'react';
import {addDays, clock, endTime, isDue, deadlineTime, longDate, minutes, nowMinutes, today, type Item} from '../domain';
import {hasSleepRecord, isNightSleep, routineIcon, sleepReply} from '../daily';
import {displayName, type Profile} from '../profile';
import {byTime} from '../rules';
import {morningConflicts, planMorning, type MorningProposal} from '../morningPlan';
import {Mascot} from './Mascot';
import {Icon} from './Icon';
import {isBirthday, birthdaysNear} from '../birthdays';

type Props = {
  items: Item[]; profile: Profile; day: string; onClose: () => void;
  onSave: (before: Item[], next: Item[]) => Promise<boolean>;
};
type Preview = {base: Item[]; profile: Profile; withSleep: Item[]; rows: MorningProposal[]; sleep?: string};
const stages = ['오늘 일정', '할 일 정리', '시간 확인'];

function wakeRecord(items: Item[], day: string) {
  if (!hasSleepRecord(items, day)) return '';
  const last = items.find(x => x.done && isNightSleep(x) && x.sleepWakeDate === day)
    ?? items.find(x => x.done && isNightSleep(x) && x.date === day && x.time < '12:00');
  return last ? clock((minutes(last.time) + last.duration) % 1440) : '';
}

export function MorningBrief({items, profile, day, onClose, onSave}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [lines, setLines] = useState('');
  const [bed, setBed] = useState('');
  const [wake, setWake] = useState('');
  const [start, setStart] = useState(() => clock(Math.min(1425, Math.ceil(Math.max(540, nowMinutes()) / 15) * 15)));
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savedWake = wakeRecord(items, day);
  const yesterday = addDays(day, -1);
  const open = birthdaysNear(items, day).filter(x => x.kind !== 'note' && !x.done && !x.routine && !routineIcon(x));
  const scheduled = open.filter(x => x.date === day)
    .sort((a, b) => Number(isDue(b)) - Number(isDue(a)) ||
      (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00') || byTime(a, b));
  const missed = open.filter(x => x.date === yesterday && x.kind === 'task').sort(byTime);
  const due = scheduled.filter(isDue);
  const conflicts = preview ? morningConflicts(preview.withSleep, profile, day, preview.rows) : [];
  const hour = nowMinutes() / 60;
  const greeting = hour < 12 ? '좋은 아침이에요' : hour < 18 ? '좋은 오후예요' : '좋은 저녁이에요';

  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.setAttribute('open', '');
    return () => el.close?.();
  }, []);
  useEffect(() => {
    const body = dialog.current?.querySelector<HTMLElement>('.morning-body');
    if (body) body.scrollTop = 0;
    dialog.current?.querySelector<HTMLElement>('h2')?.focus({preventScroll: true});
  }, [step]);

  function go(to: number) {
    setError('');
    setStep(to);
    if (to < 2) setPreview(undefined);
  }

  function arrange() {
    if (today() !== day) return setError('날짜가 바뀌었어요. 브리핑을 다시 열어 주세요.');
    if (!start) return setError('작업을 시작할 시각을 정해 주세요.');
    let withSleep = items;
    let sleep: string | undefined;
    if (!savedWake && (bed || wake)) {
      if (!bed || !wake) return setError('취침과 기상 시각을 모두 적거나 두 칸을 비워 주세요.');
      if (minutes(wake) > nowMinutes()) return setError('오늘 실제로 일어난 시각을 적어 주세요.');
      const answer = sleepReply('취침 ' + bed + ', 기상 ' + wake, items, [], day);
      if (!answer?.next) return setError(answer?.text ?? '취침 시각과 기상 시각을 다시 확인해 주세요.');
      withSleep = answer.next;
      sleep = bed + ' – ' + wake;
    }
    const plan = planMorning({items: withSleep, profile, day, now: nowMinutes(), start, selected, lines});
    if (plan.errors.length) return setError(plan.errors.join('\n'));
    if (!plan.proposals.length && !sleep) return setError('시간을 정할 일을 선택하거나 새로 적어 주세요.');
    setPreview({base: items, profile, withSleep, rows: plan.proposals, sleep});
    go(2);
  }

  async function save() {
    if (!preview || saving || conflicts.length) return;
    if (today() !== day || JSON.stringify(items) !== JSON.stringify(preview.base) ||
        JSON.stringify(profile.daily) !== JSON.stringify(preview.profile.daily)) {
      setError('그사이 일정이 바뀌었어요. 이전 단계로 돌아가 다시 배치해 주세요.');
      return;
    }
    const stamp = new Date().toISOString();
    const updates = new Map(preview.rows.filter(r => r.before).map(r => [r.before!.id, {...r.item, updatedAt: stamp}]));
    const next = preview.withSleep.map(x => updates.get(x.id) ?? x);
    for (const row of preview.rows) if (!row.before) next.push({...row.item, updatedAt: stamp});
    setSaving(true);
    try {
      if (await onSave(items, next)) onClose();
      else setError('저장하지 못했어요. 일정에 바뀐 내용이 있는지 확인해 주세요.');
    } finally { setSaving(false); }
  }

  function row(x: Item) {
    const previous = x.date === yesterday;
    const editable = !x.google?.readOnly && (previous || (!x.time && x.kind === 'task'));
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

  return <dialog ref={dialog} className="morning" role="dialog" aria-modal="true" aria-labelledby="morning-title"
    onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
    onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!saving) onClose(); } }}>
    <header>
      <span>{longDate(day)}</span>
      <div className="morning-progress" aria-label={stages[step]}>{stages.map((s, i) => <i key={s} className={i <= step ? 'lit' : ''} />)}</div>
      <button type="button" className="icon-button" disabled={saving} aria-label="브리핑 닫기" onClick={onClose}><Icon name="close" size={17} /></button>
    </header>
    <div className="morning-body" key={step}>
      <div className="morning-intro">
        <div className="morning-face" aria-hidden="true"><i /><Mascot size={62} mood={step === 1 ? 'thinking' : 'happy'} /></div>
        <div>
          <h2 id="morning-title" tabIndex={-1}>{step === 0 ? displayName(profile.name) + greeting :
            step === 1 ? '오늘 어떤 일을 할까요?' : '이렇게 배치해 볼까요?'}</h2>
          <p>{step === 0 ? due.length ? '오늘 마감인 일이 ' + due.length + '건 있어요.' :
            scheduled.length ? '오늘 남은 일정은 ' + scheduled.length + '개예요.' : '오늘은 아직 남은 일정이 없어요.'
            : step === 1 ? '떠오르는 일을 한 줄씩 적어 주세요. 빈 시간에 맞춰 볼게요.'
            : '시각을 직접 바꿀 수 있어요. 시간을 비우면 할 일로 남아요.'}</p>
        </div>
      </div>
      {step === 0 && <>
        <section>
          <h3>오늘 일정 <span>{scheduled.length}</span></h3>
          {scheduled.length ? <ul>{scheduled.map(row)}</ul> : <p>다음 단계에서 새 일정을 적을 수 있어요.</p>}
        </section>
        <section>
          <h3>어제 못 끝낸 일 <span>{missed.length}</span></h3>
          {missed.length ? <ul>{missed.map(row)}</ul> : <p>어제 남겨 둔 할 일이 없어요.</p>}
        </section>
        <p className="morning-hint">오늘 배치할 일만 선택하세요. 체크해도 완료로 바뀌지 않아요.</p>
      </>}
      {step === 1 && <>
        <div className="morning-times">
          {savedWake ? <span>오늘 기상 <strong>{savedWake}</strong></span> : <>
            <label>취침 <input type="time" value={bed} onChange={e => setBed(e.target.value)} /></label>
            <label>기상 <input type="time" value={wake} onChange={e => setWake(e.target.value)} /></label>
          </>}
          <label>작업 시작 <input type="time" value={start} onChange={e => setStart(e.target.value)} /></label>
        </div>
        {!savedWake && <p className="morning-hint">취침과 기상 기록은 건너뛰어도 돼요.</p>}
        {selected.length > 0 && <div className="morning-tags">{[...scheduled, ...missed].filter(x => selected.includes(x.id)).map(x =>
          <button type="button" key={x.id} onClick={() => setSelected(ids => ids.filter(v => v !== x.id))} aria-label={x.title + ' 배치에서 제외'}>{x.title}<Icon name="close" size={13} /></button>)}</div>}
        <label className="morning-notes">새로 할 일
          <textarea value={lines} onChange={e => setLines(e.target.value)} rows={5}
            placeholder={'발표 자료 검토 45분\n책 반납 30분\n오후 3시 팀 회의'} />
        </label>
      </>}
      {step === 2 && preview && <section>
        {preview.sleep && <p className="morning-sleep">취침 기록　{preview.sleep}</p>}
        <ul>{preview.rows.map((r, i) => <li key={r.item.id} className="morning-proposal">
          <div><span>{r.item.title}</span>
            <small>{r.before?.date === yesterday ? '어제에서 이동 · ' : ''}{r.item.duration}분{r.item.dueTime && ' · ' + r.item.dueTime + ' 마감'}{r.item.time ? ' · ' + endTime(r.item) + ' 종료' : ' · 시간 미정'}</small>
            {!r.item.time && r.reason && <small>{r.reason}</small>}</div>
          <input type="time" value={r.item.time} aria-label={r.item.title + ' 시작 시각'} disabled={saving}
            onChange={e => setPreview({...preview, rows: preview.rows.map((p, n) => n === i ? {...p, item: {...p.item, time: e.target.value}} : p)})} />
        </li>)}</ul>
      </section>}
      {(error || conflicts.length > 0) && <p className="morning-error" role="alert">{error || conflicts.join('\n')}</p>}
    </div>
    <footer>
      <button className="ghost" type="button" disabled={saving} onClick={() => step ? go(step - 1) : onClose()}>{step ? '이전' : '오늘은 건너뛰기'}</button>
      <button className="primary" type="button" disabled={saving || Boolean(conflicts.length)} onClick={() => step === 0 ? go(1) : step === 1 ? arrange() : void save()}>
        {step === 0 ? '오늘 할 일 정리하기' : step === 1 ? '빈 시간에 배치하기' : saving ? '저장 중…' : '시간표에 저장'}
        {step < 2 && <Icon name="arrow" size={17} />}
      </button>
    </footer>
  </dialog>;
}
