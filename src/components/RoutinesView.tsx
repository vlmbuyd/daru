import React, {useEffect, useState} from 'react';
import {addDays, koreanTime, nowMinutes, today} from '../domain';
import {ACTIONS, describeSchedule, nextRun, type Routine, type RoutineAction} from '../profile';
import {useProfile} from '../useProfile';
import {Icon} from './Icon';

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const ACTION_HINTS: Record<RoutineAction, string> = {
  brief: '오늘 할 일, 지금·다음 일정, 급한 미완료를 알려 줘요.',
  backlog: '아직 남은 일을 모아 보여 주고 다시 배치하자고 제안해요.',
  remind: '적어 둔 말을 알림으로 보내요.',
  ask: '적어 둔 요청을 다루에게 바로 시킬 수 있게 준비해요.',
};

const blankRoutine = (): Routine => ({
  id: Math.random().toString(36).slice(2, 10), title: '', on: true, repeat: 'daily', time: '09:00', action: 'remind', notify: true,
});

function nextLabel(r: Routine) {
  const at = nextRun(r, today(), nowMinutes());
  if (!at) return '';
  const [date, time] = at.split(' ');
  const t = today();
  const day = date === t ? '오늘' : date === addDays(t, 1) ? '내일' : `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
  return `다음 실행 ${day} ${koreanTime(time)}`;
}

function Switch({on, label, onChange}: {on: boolean; label: string; onChange: (on: boolean) => void}) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' is-on' : ''}`}
      onClick={e => { e.stopPropagation(); onChange(!on); }}><span /></button>
  );
}

/** Routines: when Daru speaks first, sends a notification, or prepares a request. */
export function RoutinesView({onRun}: {onRun: (r: Routine) => void}) {
  const {profile, save} = useProfile();
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Routine | null>(null);
  const isNew = !!draft && !profile.routines.some(r => r.id === draft.id);

  useEffect(() => {
    if (!selected) { setDraft(null); return; }
    const found = profile.routines.find(r => r.id === selected);
    if (found) setDraft(d => d?.id === found.id ? d : {...found});
  }, [selected]);

  const set = <K extends keyof Routine>(key: K, value: Routine[K]) => setDraft(d => d && {...d, [key]: value});
  const toggle = (r: Routine, on: boolean) => void save(p => ({...p, routines: p.routines.map(x => x.id === r.id ? {...x, on} : x)}));
  const valid = !!draft && draft.title.trim() && (draft.repeat !== 'weekly' || (draft.days ?? []).length > 0) && (draft.action === 'brief' || draft.action === 'backlog' || !!draft.text?.trim());

  async function commit() {
    if (!draft || !valid) return;
    const clean = {...draft, title: draft.title.trim()};
    await save(p => ({...p, routines: isNew ? [...p.routines, clean] : p.routines.map(x => x.id === clean.id ? {...clean, lastRun: x.lastRun} : x)}));
    setSelected(null);
  }
  async function remove() {
    if (!draft) return;
    await save(p => ({...p, routines: p.routines.filter(x => x.id !== draft.id)}));
    setSelected(null);
  }

  return (
    <div className={`routines${draft ? ' has-editor' : ''}`}>
      <div className="routines-main">
        <header className="routines-head">
          <div>
            <h1>루틴</h1>
            <p className="muted">정해진 때에 다루가 먼저 말을 걸고 알림을 보내요. 다루 창을 닫아 두어도 동작해요.</p>
          </div>
          <button type="button" className="primary small" onClick={() => { const r = blankRoutine(); setSelected(r.id); setDraft(r); }}>
            <Icon name="plus" size={15} /><span>새 루틴</span>
          </button>
        </header>
        <ul className="routine-list">
          {profile.routines.map(r => (
            <li key={r.id} className={`routine${r.on ? '' : ' is-off'}${selected === r.id ? ' is-selected' : ''}`}>
              <button type="button" className="routine-body" aria-label={`${r.title} 루틴 편집`} onClick={() => setSelected(s => s === r.id ? null : r.id)}>
                <Icon name="clock" size={20} />
                <span className="routine-text">
                  <strong>{r.title}</strong>
                  <small>{r.on ? `${describeSchedule(r)} · ${ACTIONS[r.action]}` : '일시 중지됨'}</small>
                  {r.on && <small className="routine-next">{nextLabel(r)}</small>}
                </span>
              </button>
              <Switch on={r.on} label={`${r.title} 켜기`} onChange={on => toggle(r, on)} />
            </li>
          ))}
          {!profile.routines.length && <li className="routine-empty muted">루틴이 없어요. 새 루틴으로 아침 브리핑이나 마감 알림을 만들어 보세요.</li>}
        </ul>
      </div>

      {draft && (
        <aside className="routine-editor" aria-label={isNew ? '새 루틴' : '루틴 편집'}>
          <header>
            <h2>{isNew ? '새 루틴' : '루틴 편집'}</h2>
            <button type="button" className="icon-button" aria-label="편집 닫기" onClick={() => setSelected(null)}><Icon name="close" size={16} /></button>
          </header>
          <label className="re-field">이름
            <input value={draft.title} maxLength={80} placeholder="예) 매일 아침 오늘 할 일 브리핑" autoFocus={isNew} onChange={e => set('title', e.target.value)} />
          </label>

          <div className="re-field">반복
            <div className="seg-control" role="radiogroup" aria-label="반복">
              {([['daily', '매일'], ['weekly', '요일 지정'], ['interval', '몇 시간마다']] as const).map(([v, l]) => (
                <button type="button" role="radio" key={v} aria-checked={draft.repeat === v}
                  onClick={() => setDraft(d => d && {...d, repeat: v, ...(v === 'weekly' && !d.days?.length ? {days: [1, 2, 3, 4, 5]} : {}), ...(v === 'interval' ? {every: d.every ?? 3, until: d.until ?? '22:00'} : {})})}>{l}</button>
              ))}
            </div>
          </div>
          {draft.repeat === 'weekly' && (
            <div className="day-chips" role="group" aria-label="요일">
              {DAY_NAMES.map((n, i) => (
                <button type="button" key={n} aria-pressed={(draft.days ?? []).includes(i)}
                  onClick={() => set('days', (draft.days ?? []).includes(i) ? (draft.days ?? []).filter(d => d !== i) : [...(draft.days ?? []), i].sort())}>{n}</button>
              ))}
            </div>
          )}
          <div className="re-row">
            <label className="re-field">{draft.repeat === 'interval' ? '시작' : '시간'}
              <input type="time" step={300} value={draft.time} onChange={e => e.target.value && set('time', e.target.value)} />
            </label>
            {draft.repeat === 'interval' && <>
              <label className="re-field">간격
                <select value={draft.every ?? 3} onChange={e => set('every', Number(e.target.value))}>
                  {[1, 2, 3, 4, 5, 6].map(h => <option key={h} value={h}>{h}시간마다</option>)}
                </select>
              </label>
              <label className="re-field">끝
                <input type="time" step={300} value={draft.until ?? '22:00'} onChange={e => e.target.value && set('until', e.target.value)} />
              </label>
            </>}
          </div>

          <div className="re-field">하는 일
            <div className="action-cards" role="radiogroup" aria-label="하는 일">
              {(Object.keys(ACTIONS) as RoutineAction[]).map(a => (
                <button type="button" role="radio" key={a} aria-checked={draft.action === a} onClick={() => set('action', a)}>
                  <strong>{ACTIONS[a]}</strong><small>{ACTION_HINTS[a]}</small>
                </button>
              ))}
            </div>
          </div>
          {(draft.action === 'remind' || draft.action === 'ask') && (
            <label className="re-field">{draft.action === 'ask' ? '다루에게 할 요청' : '알림 내용'}
              <textarea rows={3} maxLength={500} value={draft.text ?? ''}
                placeholder={draft.action === 'ask' ? '예) 이번 주 공부 시간을 돌아보고 다음 주 계획을 짜 줘' : '예) 물 마시고 스트레칭하기'}
                onChange={e => set('text', e.target.value)} />
            </label>
          )}
          <label className="inline"><input type="checkbox" checked={draft.notify} onChange={e => set('notify', e.target.checked)} />Mac 알림도 보내기</label>

          <footer>
            {!isNew && <button type="button" className="danger ghost" onClick={() => void remove()}>삭제</button>}
            <button type="button" className="ghost" disabled={!valid} onClick={() => draft && onRun(draft)}><Icon name="play" size={13} /><span>지금 실행해 보기</span></button>
            <button type="button" className="primary" disabled={!valid} onClick={() => void commit()}>{isNew ? '추가' : '저장'}</button>
          </footer>
        </aside>
      )}
    </div>
  );
}
