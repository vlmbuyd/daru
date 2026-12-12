import {useImeEnter} from '../useImeEnter';
import {Select} from './Select';
import React, {useEffect, useRef, useState} from 'react';
import {
  addDays, isDue, categoryKey, categoryLabel, clock, colorOf, inMonthView, isSleepSlice, minutes, overlaps, splitAtMidnight, today, validate,
  type CategoryColors, type CategoryLabels, type Item,
} from '../domain';
import {Icon} from './Icon';
import {CategoryIcon} from './CategoryIcon';
import {changeDailyTimes, dailyKey, dailyTimeDraft, isDaily, isDailyPlan, type DailyTime} from '../daily';
import type {Profile} from '../profile';
import {classify} from '../rules';
import {once, repeatDates, type RepeatChoice} from '../series';
import {DatePicker, TimePicker} from './SchedulePickers';
import {AddCategory, DailyTimeEditor, RepeatOptions, type NewCategory} from './EditorOptions';

type Props = {
  draft: Item;
  isNew: boolean;
  items: Item[];
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
  warnings: string[];
  busy: boolean;
  profile?: Profile;
  saveProfile?: (change: (profile: Profile) => Profile) => Promise<boolean>;
  onSave: (item: Item, repeat: RepeatChoice, category?: NewCategory) => void;
  onDelete: (item: Item) => void;
  onClose: () => void;
  /** Opens the category manager over the editor. */
  onManageCategories?: () => void;
};

/** Edit dialog: title, when, category and importance up front; the rest behind 더보기. */
export function Editor({draft: initial, isNew, items, palette: baseColors, categoryLabels: baseLabels, warnings: initialWarnings, busy, profile, saveProfile, onSave, onDelete, onClose, onManageCategories}: Props) {
  const [draft, setDraft] = useState(initial);
  const [repeat, setRepeat] = useState<RepeatChoice>(once);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<NewCategory>();
  const palette = pending ? {...baseColors, [pending.key]: pending.color} : baseColors;
  const categoryLabels = pending ? {...baseLabels, [pending.key]: pending.label} : baseLabels;
  const [warnings, setWarnings] = useState(initialWarnings);
  const [details, setDetails] = useState(false);
  const [error, setError] = useState('');
  const [logDate, setLogDate] = useState(today());
  const slotKey = !isNew && profile && saveProfile ? dailyKey(initial) : undefined;
  const [daily, setDaily] = useState(false);
  const [dailyDraft, setDailyDraft] = useState<DailyTime>();
  const [saving, setSaving] = useState(false);
  const [dailyError, setDailyError] = useState('');
  const [dailyNotice, setDailyNotice] = useState('');
  const otherEdits = creating || !!pending || (Object.keys(draft) as (keyof Item)[]).some(key =>
    key !== 'time' && key !== 'duration' && draft[key] !== initial[key]);
  // Saved on close for an existing item; a new one still waits for 저장.
  const changed = !isNew && (!!pending || repeat.mode !== 'once' || JSON.stringify(draft) !== JSON.stringify(initial));
  const dailyTime = slotKey && profile ? dailyDraft ?? dailyTimeDraft(profile.daily.slots[slotKey], initial, draft) : undefined;
  const dialogRef = useRef<HTMLDivElement>(null);
  // Leave the selected hours visible beside the editor whenever space permits.
  React.useLayoutEffect(() => {
    const card = document.querySelector('.timeline .ev-new');
    const panel = dialogRef.current;
    if (!card || !panel) return;
    const position = () => {
      const {left, right} = card.getBoundingClientRect();
      const width = panel.offsetWidth;
      const center = (window.innerWidth - width) / 2;
      const target = left > window.innerWidth - right ? Math.min(center, left - width - 16) : Math.max(center, right + 16);
      panel.style.marginLeft = (Math.max(16, Math.min(window.innerWidth - width - 16, target)) - 16) + 'px';
      panel.style.justifySelf = 'start';
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, []);
  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Enter in a text field saves once, also right after typing Hangul.
  const enter = useImeEnter(() => formRef.current?.requestSubmit());

  useEffect(() => {
    titleRef.current?.focus();
    titleRef.current?.select();
  }, []);
  useEffect(() => { if (dailyNotice) titleRef.current?.focus(); }, [dailyNotice]);

  const set = <K extends keyof Item>(key: K, value: Item[K]) => {
    setDraft(d => ({...d, [key]: value}));
    setError('');
    if (key === 'date' || key === 'time') setWarnings([]);
    if (key === 'time') setDailyDraft(undefined);
    if ((key === 'date' && !value) || (key === 'kind' && value === 'note')) setRepeat(once);
  };

  const start = draft.time ? minutes(draft.time) : 0;
  const overnight = !!draft.time && start + draft.duration > 1440;
  const end = draft.time ? clock((start + draft.duration) % 1440) : '';
  let conflict = overlaps(draft, items);
  if (isNew && overnight && draft.date) {
    const tomorrow = {...draft, date: addDays(draft.date, 1), time: '00:00', duration: start + draft.duration - 1440};
    conflict ||= overlaps(tomorrow, items.filter(x => !isDailyPlan(x)));
  }
  const dates = repeatDates(draft.date, repeat);
  const repeating = repeat.mode !== 'once';
  const collided = repeating && dates.slice(1).some(date => overlaps({...draft, id: '', date}, items));
  const auto = !draft.category && isNew ? classify(draft.title, items) : undefined;
  const category = categoryKey(draft.category ?? auto, palette);
  const color = colorOf({...draft, category}, palette);

  function setEnd(value: string) {
    if (!draft.time || !value) return;
    setDailyDraft(undefined);
    let span = (value === '00:00' ? 1440 : minutes(value)) - start;
    if (span <= 0) span += 1440;
    setError('');
    setDraft(d => ({...d, duration: Math.min(1440, Math.max(isSleepSlice({...d, duration: span}) ? 1 : 15, span))}));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = {...draft, title: draft.title.trim()};
    if (creating || leaving || daily || saving) return;
    if (!isNew && !changed) { discard(); return; }
    if (!next.title) { setError('제목을 적어 주세요.'); return; }
    if (!dates.length) { setError('반복 횟수를 확인해 주세요.'); return; }
    if (next.kind === 'note' && initial.kind !== 'note') {
      next.done = false;
      next.deadline = false;
      next.dueTime = undefined;
    }
    if (repeating && overnight) { setError('반복 일정은 자정 안에 끝나도록 시간을 정해 주세요.'); return; }
    if (next.time && !next.date) { setError('시간이 있으면 날짜도 골라 주세요.'); setDetails(true); return; }
    if (!isNew && overnight) { setError('기존 일정은 자정까지만 수정할 수 있어요. 자정 이후는 새 일정으로 추가해 주세요.'); return; }
    try { validate(isNew ? splitAtMidnight(next, next.id + '-next') : [next]); } catch (err) { setError((err as Error).message); return; }
    onSave(next, repeat, pending?.key === next.category ? pending : undefined);
  }

  function trapFocus(e: React.KeyboardEvent) {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const nodes = [...dialogRef.current.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,textarea:enabled')]
      .filter(node => !node.closest('[hidden]'));
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  const [leaving, setLeaving] = useState(false);
  function switchScope(next: boolean) {
    setDaily(next);
    setDailyError('');
    setDailyNotice('');
  }
  async function saveDaily() {
    if (!slotKey || !dailyTime || !saveProfile || saving || leaving) return;
    setSaving(true);
    setDailyError('');
    try {
      const ok = await saveProfile(p => changeDailyTimes(p, {[slotKey]: dailyTime}));
      if (!ok) throw Error();
      if (!otherEdits) { onClose(); return; }
      switchScope(false);
      setDailyDraft(undefined);
      setDailyNotice('반복 시간을 저장했어요. 이날만 바꾼 내용은 창을 닫을 때 함께 저장해요.');
    } catch { setDailyError('반복 시간을 저장하지 못했어요. 다시 시도해 주세요.'); }
    finally { setSaving(false); }
  }
  /** Closes without saving. */
  const discard = () => {
    if (leaving || saving) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setLeaving(true);
    window.setTimeout(onClose, reduced ? 0 : 150);
  };
  /** An existing item keeps what was changed: closing the window saves it. */
  const leave = () => {
    if (leaving || saving) return;
    if (daily && otherEdits) { switchScope(false); return; }
    if (creating) { setCreating(false); return; }
    if (changed && !daily) { formRef.current?.requestSubmit(); return; }
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setLeaving(true);
    window.setTimeout(onClose, reduced ? 0 : 150);
  };

  return (
    <div className={`backdrop${leaving ? ' is-leaving' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) leave(); }}>
      <div className="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title" ref={dialogRef}
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); leave(); return; } trapFocus(e); }}>
        <h2 id="editor-title" className="sr-only">{isNew ? '새 항목' : '항목 수정'}</h2>
        {slotKey && <div className="ed-scope">
          <span><Icon name="refresh" size={15} />변경 범위</span>
          <div className="seg-group" role="group" aria-label="변경 범위">
            <button type="button" aria-pressed={!daily} disabled={saving || busy} onClick={() => switchScope(false)}>이날만</button>
            <button type="button" aria-pressed={daily} disabled={saving || busy} onClick={() => switchScope(true)}>매일</button>
          </div>
        </div>}
        {daily && slotKey && profile && dailyTime && <DailyTimeEditor slotKey={slotKey} profile={profile}
          value={dailyTime} busy={saving || busy} otherEdits={otherEdits} error={dailyError}
          onChange={value => { setDailyDraft(value); setDailyError(''); }} onSave={() => void saveDaily()}
          onClose={leave} onCancel={() => { setDailyDraft(undefined); switchScope(false); }} />}
        <form ref={formRef} onSubmit={submit} hidden={daily}>
          {dailyNotice && <p className="ed-saved" role="status">{dailyNotice}</p>}
          <div className="ed-top">
            {draft.kind !== 'note'
              ? <button type="button" className={`round-check${draft.done ? ' is-on' : ''}`} aria-pressed={draft.done} aria-label={draft.done ? '완료 취소' : '완료로 표시'}
                  onClick={() => set('done', !draft.done)}><Icon name="check" size={14} /></button>
              : <span className="ed-dot" style={{background: color}} aria-hidden="true" />}
            <label className="title-field">
              <span className="sr-only">제목</span>
              <input {...enter} ref={titleRef} required maxLength={2000} value={draft.title} placeholder="무엇을 할까요?"
                onChange={e => set('title', e.target.value)} />
            </label>
            <button type="button" className="icon-button" aria-label="닫기" onClick={leave}><Icon name="close" size={16} /></button>
          </div>

          <div className="ed-section">
            <div className="ed-when">
              <DatePicker label="날짜" value={draft.date} onChange={date => {
                set('date', date);
                if (!date) { set('time', ''); set('dueTime', undefined); }
              }} />
              {draft.date && (draft.time ? <>
                <TimePicker label="시작" value={draft.time} onChange={v => set('time', v)} />
                <span className="muted" aria-hidden="true">–</span>
                <TimePicker label="종료" value={end} onChange={setEnd} />
                <button type="button" className="icon-button" aria-label="시간 빼기" title="시간 없이 저장" onClick={() => set('time', '')}>
                  <Icon name="close" size={14} />
                </button>
              </> : <button type="button" className="ghost small ed-time-add" onClick={() => set('time', '09:00')}><Icon name="plus" size={15} />시간 정하기</button>)}
            </div>
            <RepeatOptions draft={draft} original={initial} items={items} value={repeat} onChange={setRepeat} />
          </div>
          <div className="ed-section">
            <div className="ed-heading">분류 {auto && <small>제목에 맞춰 골랐어요</small>}</div>
            <div className="ed-cats" role="radiogroup" aria-label="분류">
              {Object.keys(palette).map(c => (
                <button type="button" role="radio" key={c} aria-checked={category === c} style={{'--c': palette[c]} as React.CSSProperties}
                  onClick={() => setDraft(d => ({...d, category: c, color: undefined}))}>
                  <i aria-hidden="true" /><CategoryIcon categoryKey={c} />{categoryLabel(c, categoryLabels)}
                </button>
              ))}
              {!creating && !pending && <button type="button" className="ed-add-button" aria-label="분류 추가" onClick={() => setCreating(true)}>
                <Icon name="plus" size={14} />추가
              </button>}
              {onManageCategories && !creating && <button type="button" className="ed-add-button ed-manage-button" aria-label="분류 편집"
                title="분류 이름, 아이콘, 색 바꾸기" onClick={onManageCategories}>
                <Icon name="sliders" size={14} />편집
              </button>}
            </div>
            {creating && <AddCategory palette={palette} labels={categoryLabels} onCancel={() => setCreating(false)}
              onAdd={c => { setPending(c); setDraft(d => ({...d, category: c.key, color: undefined})); setCreating(false); }} />}
            {pending && <div className="ed-color-override">
              <span>{pending.key === draft.category ? '일정과 함께 새 분류를 저장해요.' : '선택하지 않은 새 분류는 저장하지 않아요.'}</span>
              <button type="button" className="link" onClick={() => {
                if (draft.category === pending.key) set('category', initial.category);
                setPending(undefined);
              }}>추가 취소</button></div>}
          {draft.color && <div className="ed-color-override">
            <i style={{background: draft.color}} aria-hidden="true" />
            <span>이 항목에는 따로 지정한 색을 써요.</span>
            <button type="button" className="link" onClick={() => set('color', undefined)}>분류 색으로</button>
          </div>}

          </div>
          <div className="ed-flags">
            <button type="button" aria-pressed={draft.priority === '높음'} onClick={() => set('priority', draft.priority === '높음' ? '보통' : '높음')}>중요</button>
            {draft.kind !== 'note' && <button type="button" aria-pressed={isDue(draft)} title="제출·납부처럼 끝내야 하는 기한이 있을 때 켜세요. 행사나 기념일은 일정으로 남겨요." onClick={() => setDraft(d => ({...d, deadline: !isDue(d), dueTime: undefined}))}>마감</button>}
            <label className="month-choice">월간
              <Select aria-label="월간 표시" value={draft.monthly === undefined ? 'auto' : draft.monthly ? 'show' : 'hide'}
                onChange={e => set('monthly', e.target.value === 'auto' ? undefined : e.target.value === 'show')}>
                <option value="auto">자동 ({inMonthView({...draft, category, routine: repeating || draft.routine, monthly: undefined}) ? '표시' : '숨김'})</option>
                <option value="show">항상 표시</option>
                <option value="hide">항상 숨김</option>
              </Select>
            </label>
            <button type="button" className="link ed-more-toggle" aria-expanded={details} onClick={() => setDetails(x => !x)}>{details ? '접기' : '더보기'}</button>
          </div>

          {isDue(draft) && draft.kind !== 'note' && draft.date && <div className="ed-when ed-deadline">
            마감 시각
            <TimePicker label="마감 시각" value={draft.dueTime === '24:00' ? '00:00' : draft.dueTime ?? draft.time}
              onChange={v => set('dueTime', v === '00:00' ? '24:00' : v || undefined)} />
            {draft.dueTime === '24:00' && <span className="muted">이날 밤 자정</span>}
            {draft.dueTime && <button type="button" className="link" onClick={() => set('dueTime', undefined)}>{draft.time ? '시작과 맞추기' : '시각 지우기'}</button>}
          </div>}

          {details && (
            <div className="fields">
              {!isDaily(initial) && !initial.seriesId && <label className="ed-type">기록 방식
                <Select aria-label="기록 방식" value={draft.kind} onChange={e => set('kind', e.target.value as Item['kind'])}>
                  <option value="task">할 일 · 완료율에 포함</option>
                  <option value="event">약속과 일정 · 완료율에서 제외</option>
                  <option value="note">메모 · 체크 없이 기록</option>
                </Select>
              </label>}
              <label>이 항목 색
                <span className="color-row">
                  <input type="color" value={color} onChange={e => set('color', e.target.value)} />
                </span>
              </label>
              {category === '공부' || draft.studyLog ? <div className="study">
                <span>공부 기록</span>
                <DatePicker label="공부한 날짜" value={logDate} onChange={setLogDate} />
                <label><span className="sr-only">실제 공부 시간(분)</span>
                  <input type="number" aria-label="실제 공부 시간(분)" min={0} max={1440} placeholder="분" disabled={!logDate}
                    value={draft.studyLog?.[logDate] ?? ''}
                    onChange={e => {
                      const log = {...draft.studyLog};
                      if (e.target.value) log[logDate] = Math.max(0, Math.min(1440, Math.round(Number(e.target.value))));
                      else delete log[logDate];
                      set('studyLog', Object.keys(log).length ? log : undefined);
                    }} />
                </label>
              </div> : null}
            </div>
          )}

          {overnight && isNew && <p className="notice-box">다음 날 {end}까지예요. 자정을 기준으로 두 일정으로 나눠 저장해요.</p>}
          {(warnings.length > 0 || conflict || collided || error) && (
            <div className="notice-box" role="alert">
              {warnings.map(w => <p key={w}>{w}</p>)}
              {conflict && <p>다른 일정과 시간이 겹쳐요. 기존 일정은 옮기지 않아요.</p>}
              {collided && <p>반복할 날짜에 시간이 겹치는 일정이 있어요. 기존 일정은 그대로 둬요.</p>}
              {error && <p>{error}</p>}
            </div>
          )}

          <footer>
            {!isNew && <button type="button" className="danger ghost" disabled={busy} onClick={() => onDelete(draft)}>삭제</button>}
            {!isNew && <span className="ed-autosave muted" aria-live="polite">{changed ? '닫으면 저장돼요' : ''}</span>}
            {isNew ? <button type="button" className="ghost" onClick={leave}>취소</button>
              : changed && <button type="button" className="ghost" onClick={discard}>되돌리기</button>}
            <button type="submit" className="primary" disabled={busy || creating || !draft.title.trim() || !dates.length}>
              {conflict || collided || warnings.length || repeat.stop ? '확인하고 저장' : repeating ? dates.length + '회 저장' : isNew ? '저장' : '완료'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
