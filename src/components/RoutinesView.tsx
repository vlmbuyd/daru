import React, {useState} from 'react';
import {addDays, koreanTime, nowMinutes, today} from '../domain';
import {ACTIONS, describeSchedule, nextRun, type Routine, type RoutineAction} from '../profile';
import {useProfile} from '../useProfile';
import {isMorningTime, type Prefs} from '../prefs';
import {Icon} from './Icon';
import {dailyKeys, dailyLabels, SLEEP_CHECK, validSlot, type DailyKey, type DailySettings} from '../daily';

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
const ACTION_HINTS: Record<RoutineAction, string> = {
  upcoming: '오늘 마감할 일이나 이번 주 다음 일정을 알려 드려요. 없으면 건너뛰어요.',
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

function Switch({on, label, onChange, disabled}: {on: boolean; label: string; onChange: (on: boolean) => void; disabled: boolean}) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`switch${on ? ' is-on' : ''}`}
      onClick={e => { e.stopPropagation(); onChange(!on); }}><span /></button>
  );
}

type Props = {
  onRun: (r: Routine) => void;
  morning?: Prefs['morning'];
  onMorningChange?: (pref: Prefs['morning']) => void;
  onMorningOpen?: () => void;
};

function MorningSettings({morning, onMorningChange, onMorningOpen}: Omit<Props, 'onRun'>) {
  if (!morning) return null;
  const {enabled, mode, time} = morning;
  const disabled = !enabled || !onMorningChange;
  const change = (patch: Partial<Prefs['morning']>) => onMorningChange?.({...morning, ...patch});
  return <section className="morning-settings" aria-label="아침 브리핑">
    <div className="morning-row">
      <h2>아침 브리핑</h2>
      {onMorningOpen && <button type="button" className="ghost small" onClick={onMorningOpen}>지금 열기</button>}
    </div>
    <div className="routine-list morning-card">
      <div className="morning-row">
        <strong>브리핑 창 자동으로 열기</strong>
        <Switch label="아침 브리핑 창 자동으로 열기" on={enabled} disabled={!onMorningChange} onChange={value => change({enabled: value})} />
      </div>
      <div className="morning-options" role="radiogroup" aria-label="아침 브리핑을 여는 시점">
        <label><input type="radio" name="morning-mode" disabled={disabled} checked={mode === 'first'}
          onChange={() => change({mode: 'first'})} />처음 사용할 때</label>
        <label><input type="radio" name="morning-mode" disabled={disabled} checked={mode === 'time'}
          onChange={() => change({mode: 'time'})} />시간 지정</label>
        {mode === 'time' && <input type="time" step={60} aria-label="아침 브리핑 시간" value={time} disabled={disabled}
          onChange={e => { if (isMorningTime(e.target.value)) change({time: e.target.value}); }} />}
      </div>
      <p className="muted">{!enabled ? '자동으로 열지 않아도 ‘지금 열기’로 브리핑을 볼 수 있어요.'
        : mode === 'first' ? '오전 5시 이후 다루를 처음 사용할 때 하루 한 번 열려요.'
        : `매일 ${koreanTime(time)}에 한 번 열려요. 다루를 더 늦게 켠 날에는 앱을 시작할 때 열려요.`}</p>
    </div>
    <p className="muted">채팅으로 받는 브리핑은 아래 ‘채팅 알림’에서 따로 설정해요.</p>
  </section>;
}

/** Routines: when Daru speaks first, sends a notification, or prepares a request. */
export function RoutinesView({onRun, morning, onMorningChange, onMorningOpen}: Props) {
  const {profile, save: write, ready} = useProfile();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  async function save(change: Parameters<typeof write>[0]) {
    if (!ready || saving) return false;
    setSaving(true);
    const saved = await write(change);
    setSaveError(!saved);
    setSaving(false);
    return saved;
  }
  const [times, setTimes] = useState<DailySettings['slots'] | null>(null);
  const slots = times ?? profile.daily.slots;
  const invalid = dailyKeys.find(k => !validSlot(k, slots[k]));
  const changeTime = (key: DailyKey, field: 'start' | 'end', value: string) =>
    setTimes({...slots, [key]: {...slots[key], [field]: value}});
  async function saveTimes() {
    if (!times || invalid) return;
    const saved = await save(p => {
      const next = {...times};
      for (const key of dailyKeys) next[key] = {...times[key], on: p.daily.slots[key].on};
      // Keep a separately customized reminder time independent of the sleep schedule.
      const routines = p.routines.map(r => r.id === SLEEP_CHECK && r.time === p.daily.slots.sleep.end
        ? {...r, time: next.sleep.end} : r);
      return {...p, routines, daily: {...p.daily, slots: next}};
    });
    if (saved) setTimes(current => current === times ? null : current);
  }
  async function toggleDaily(key: DailyKey, on: boolean) {
    await save(p => ({...p, daily: {...p.daily, slots: {...p.daily.slots,
      [key]: {...p.daily.slots[key], on},
    }}}));
  }
  // Keep only the fields the person changed. A wake-time change or a toggle can
  // update the same reminder while this editor is open.
  const [editor, setEditor] = useState<{id: string; created?: Routine; changes: Partial<Routine>} | null>(null);
  const selected = editor?.id;
  const base = editor?.created ?? profile.routines.find(r => r.id === selected);
  const draft = base && editor ? {...base, ...editor.changes} : null;
  const isNew = !!editor?.created;
  const patch = (changes: Partial<Routine>) => setEditor(e => e && {...e, changes: {...e.changes, ...changes}});
  const set = <K extends keyof Routine>(key: K, value: Routine[K]) => patch({[key]: value});
  const toggle = (r: Routine, on: boolean) => void save(p => ({...p, routines: p.routines.map(x => x.id === r.id ? {...x, on} : x)}));
  const valid = !!draft && draft.title.trim() && (draft.repeat !== 'weekly' || (draft.days ?? []).length > 0) && (draft.repeat !== 'interval' || draft.time <= (draft.until ?? '22:00')) && (draft.action === 'upcoming' || draft.action === 'brief' || draft.action === 'backlog' || !!draft.text?.trim());

  async function commit() {
    if (!draft || !valid || !editor) return;
    const clean = {...draft, title: draft.title.trim()};
    const saved = await save(p => ({...p, routines: isNew ? [...p.routines, clean] : p.routines.map(x =>
      x.id === clean.id ? {...x, ...editor.changes, title: clean.title} : x)}));
    if (saved) setEditor(e => e === editor ? null : e);
  }
  async function remove() {
    if (!draft) return;
    const saved = await save(p => ({...p, routines: p.routines.filter(x => x.id !== draft.id)}));
    if (saved) setEditor(e => e === editor ? null : e);
  }

  return (
    <div className={`routines${draft ? ' has-editor' : ''}`}>
      <div className="routines-main">
        <header className="routines-head">
          <div>
            <h1>루틴</h1>
            <p className="muted">매일 반복할 일정과 채팅 알림을 설정하세요.</p>
          </div>
          <button type="button" className="primary small" disabled={!ready || saving} onClick={() => { const r = blankRoutine(); setEditor({id:r.id, created:r, changes:{}}); }}>
            <Icon name="plus" size={15} /><span>새 루틴</span>
          </button>
        </header>
        {saveError && <p className="error-text" role="alert">루틴을 저장하지 못했어요. 다시 시도해 주세요.</p>}
        <MorningSettings morning={morning} onMorningChange={onMorningChange} onMorningOpen={onMorningOpen} />
        {ready && (
          <section className="daily-settings" aria-label="매일 반복할 일정">
            <h2>매일 반복할 일정</h2>
            <p className="muted">오늘부터 일요일까지 시간표에 표시하고, 월요일마다 새 주의 일정을 채워요. 시간표에서 바꾸거나 삭제하면 그날에만 적용돼요.</p>
            <ul className="routine-list">
              {dailyKeys.map(key => {
                const slot = slots[key], label = dailyLabels[key];
                const on = profile.daily.slots[key].on;
                return (
                  <li className={`routine daily-time${on ? '' : ' is-off'}`} key={key}>
                    <strong>{label}</strong>
                    <div className="daily-period">
                      <input type="time" aria-label={key === 'sleep' ? '취침 시간' : `${label} 시작`} step={60} value={slot.start}
                        onChange={e => changeTime(key, 'start', e.target.value)} />
                      <span aria-hidden="true">–</span>
                      {key === 'sleep' && slot.end && slot.end < slot.start && <small>다음 날</small>}
                      <input type="time" aria-label={key === 'sleep' ? '기상 시간' : `${label} 종료`} step={60} value={slot.end}
                        onChange={e => changeTime(key, 'end', e.target.value)} />
                    </div>
                    <Switch on={on} label={`${label} 매일 표시`} disabled={saving} onChange={value => void toggleDaily(key, value)} />
                  </li>
                );
              })}
            </ul>
            {times && <div className="daily-actions">
              {invalid && <small role="alert">{invalid === 'sleep' ? '취침부터 기상까지 15분에서 18시간 사이로 설정해 주세요.' : `${dailyLabels[invalid]} 시간을 15분 이상으로 설정하세요.`}</small>}
              <button type="button" className="ghost small" onClick={() => setTimes(null)}>취소</button>
              <button type="button" className="primary small" disabled={saving || !!invalid} onClick={() => void saveTimes()}>시간 저장</button>
            </div>}
          </section>
        )}
        <h2 className="daily-reminders">채팅 알림</h2>
        <ul className="routine-list">
          {ready && profile.routines.map(r => (
            <li key={r.id} className={`routine${r.on ? '' : ' is-off'}${selected === r.id ? ' is-selected' : ''}`}>
              <button type="button" className="routine-body" aria-label={`${r.title} 루틴 편집`} onClick={() => setEditor(e => e?.id === r.id ? null : {id:r.id, changes:{}})}>
                <Icon name="clock" size={20} />
                <span className="routine-text">
                  <strong>{r.title}</strong>
                  <small>{r.on ? r.id === SLEEP_CHECK ? `${describeSchedule(r)}, 기록이 없는 날에만 물어봐요.` : `${describeSchedule(r)}, ${ACTIONS[r.action]}` : '일시 중지됨'}</small>
                  {r.on && <small className="routine-next">{nextLabel(r)}</small>}
                </span>
              </button>
              <Switch on={r.on} label={`${r.title} 켜기`} disabled={saving} onChange={on => toggle(r, on)} />
            </li>
          ))}
          {!profile.routines.length && <li className="routine-empty muted">루틴이 없어요. 새 루틴으로 아침 브리핑이나 마감 알림을 만들어 보세요.</li>}
        </ul>
      </div>

      {draft && (
        <aside className="routine-editor" aria-label={isNew ? '새 루틴' : '루틴 편집'}>
          <header>
            <h2>{isNew ? '새 루틴' : '루틴 편집'}</h2>
            <button type="button" className="icon-button" aria-label="편집 닫기" onClick={() => setEditor(null)}><Icon name="close" size={16} /></button>
          </header>
          <label className="re-field">이름
            <input value={draft.title} maxLength={80} placeholder="예) 매일 아침 오늘 할 일 브리핑" autoFocus={isNew} onChange={e => set('title', e.target.value)} />
          </label>

          <div className="re-field">반복
            <div className="seg-control" role="radiogroup" aria-label="반복">
              {([['daily', '매일'], ['weekly', '요일 지정'], ['interval', '몇 시간마다']] as const).map(([v, l]) => draft.id === SLEEP_CHECK && v === 'interval' ? null : (
                <button type="button" role="radio" key={v} aria-checked={draft.repeat === v}
                  onClick={() => patch({repeat: v, ...(v === 'weekly' && !draft.days?.length ? {days: [1, 2, 3, 4, 5]} : {}), ...(v === 'interval' ? {every: draft.every ?? 3, until: draft.until ?? '22:00'} : {})})}>{l}</button>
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

          {draft.repeat === 'interval' && draft.time > (draft.until ?? '22:00') && <p className="error-text" role="alert">종료 시각을 시작 시각보다 늦게 정해 주세요.</p>}
          {draft.id === SLEEP_CHECK ? <p className="muted">취침 기록이 없는 날에는 채팅에서 어제 잠든 시간과 오늘 일어난 시간을 물어봐요.</p> : <>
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
          </>}
          <label className="inline"><input type="checkbox" checked={draft.notify} onChange={e => set('notify', e.target.checked)} />Mac 알림도 보내기</label>

          <footer>
            {!isNew && <button type="button" className="danger ghost" disabled={saving} onClick={() => void remove()}>삭제</button>}
            <button type="button" className="ghost" disabled={!valid} onClick={() => draft && onRun(draft)}><Icon name="play" size={13} /><span>지금 실행해 보기</span></button>
            <button type="button" className="primary" disabled={saving || !valid} onClick={() => void commit()}>{isNew ? '추가' : '저장'}</button>
          </footer>
        </aside>
      )}
    </div>
  );
}
