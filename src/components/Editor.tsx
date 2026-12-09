import {useImeEnter} from '../useImeEnter';
import React, {useEffect, useRef, useState} from 'react';
import {
  addDays, categoryKey, categoryLabel, clock, colorOf, inMonthView, isSleepSlice, minutes, overlaps, splitAtMidnight, today, validate,
  type CategoryColors, type CategoryLabels, type Item,
} from '../domain';
import {Icon} from './Icon';
import {isDailyPlan} from '../daily';

type Props = {
  draft: Item;
  isNew: boolean;
  items: Item[];
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
  warnings: string[];
  busy: boolean;
  onSave: (item: Item) => void;
  onDelete: (item: Item) => void;
  onClose: () => void;
};

/** Edit dialog: title, when, category and importance up front; the rest behind 더보기. */
export function Editor({draft: initial, isNew, items, palette, categoryLabels, warnings: initialWarnings, busy, onSave, onDelete, onClose}: Props) {
  const [draft, setDraft] = useState(initial);
  const [warnings, setWarnings] = useState(initialWarnings);
  const [details, setDetails] = useState(false);
  const [error, setError] = useState('');
  const [logDate, setLogDate] = useState(today());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Enter in a text field saves once, also right after typing Hangul.
  const enter = useImeEnter(() => formRef.current?.requestSubmit());

  useEffect(() => {
    titleRef.current?.focus();
    titleRef.current?.select();
  }, []);

  const set = <K extends keyof Item>(key: K, value: Item[K]) => {
    setDraft(d => ({...d, [key]: value}));
    setError('');
    if (key === 'date' || key === 'time') setWarnings([]);
  };

  const start = draft.time ? minutes(draft.time) : 0;
  const overnight = !!draft.time && start + draft.duration > 1440;
  const end = draft.time ? clock((start + draft.duration) % 1440) : '';
  let conflict = overlaps(draft, items);
  if (isNew && overnight && draft.date) {
    const tomorrow = {...draft, date: addDays(draft.date, 1), time: '00:00', duration: start + draft.duration - 1440};
    conflict ||= overlaps(tomorrow, items.filter(x => !isDailyPlan(x)));
  }
  const color = colorOf(draft, palette);

  function setEnd(value: string) {
    if (!draft.time || !value) return;
    let span = (value === '00:00' ? 1440 : minutes(value)) - start;
    if (span <= 0) span += 1440;
    setError('');
    setDraft(d => ({...d, duration: Math.min(1440, Math.max(isSleepSlice({...d, duration: span}) ? 1 : 15, span))}));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = {...draft, title: draft.title.trim()};
    if (next.time && !next.date) { setError('시간이 있으면 날짜도 골라 주세요.'); setDetails(true); return; }
    if (!isNew && overnight) { setError('기존 일정은 자정까지만 수정할 수 있어요. 자정 이후는 새 일정으로 추가해 주세요.'); return; }
    try { validate(isNew ? splitAtMidnight(next, next.id + '-next') : [next]); } catch (err) { setError((err as Error).message); return; }
    onSave(next);
  }

  function trapFocus(e: React.KeyboardEvent) {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const nodes = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')];
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    if (leaving) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setLeaving(true);
    window.setTimeout(onClose, reduced ? 0 : 150);
  };
  const category = categoryKey(draft.category, palette);

  return (
    <div className={`backdrop${leaving ? ' is-leaving' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) leave(); }}>
      <div className="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title" ref={dialogRef}
        onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); leave(); return; } trapFocus(e); }}>
        <h2 id="editor-title" className="sr-only">{isNew ? '새 항목' : '항목 수정'}</h2>
        <form ref={formRef} onSubmit={submit}
          onCompositionStart={enter.onCompositionStart} onCompositionEnd={enter.onCompositionEnd}
          onKeyDown={e => { if ((e.target as HTMLElement).tagName === 'INPUT') enter.onKeyDown(e); }}>
          <div className="ed-top">
            {draft.kind !== 'note'
              ? <button type="button" className={`round-check${draft.done ? ' is-on' : ''}`} aria-pressed={draft.done} aria-label={draft.done ? '완료 취소' : '완료로 표시'}
                  onClick={() => set('done', !draft.done)}><Icon name="check" size={14} /></button>
              : <span className="ed-dot" style={{background: color}} aria-hidden="true" />}
            <label className="title-field">
              <span className="sr-only">제목</span>
              <input ref={titleRef} required maxLength={2000} value={draft.title} placeholder="무엇을 할까요?"
                onChange={e => set('title', e.target.value)} />
            </label>
            <button type="button" className="icon-button" aria-label="닫기" onClick={leave}><Icon name="close" size={16} /></button>
          </div>

          <div className="ed-kind" role="radiogroup" aria-label="종류">
            {([['task', '할 일'], ['event', '일정'], ['note', '메모']] as const).map(([k, label]) => (
              <button type="button" role="radio" key={k} aria-checked={draft.kind === k} onClick={() => set('kind', k)}>{label}</button>
            ))}
          </div>

          <div className="ed-when">
            <label className="ed-pill"><span className="sr-only">날짜</span>
              <input type="date" aria-label="날짜" value={draft.date} onChange={e => set('date', e.target.value)} />
            </label>
            {draft.date && (draft.time ? <>
              <label className="ed-pill"><span className="sr-only">시작</span>
                <input type="time" step={60} aria-label="시작" value={draft.time} onChange={e => set('time', e.target.value)} /></label>
              <span className="muted" aria-hidden="true">–</span>
              <label className="ed-pill"><span className="sr-only">종료</span>
                <input type="time" step={60} aria-label="종료" value={end} onChange={e => setEnd(e.target.value)} /></label>
              <button type="button" className="link" onClick={() => set('time', '')}>시간 빼기</button>
            </> : <button type="button" className="ghost small" onClick={() => set('time', '09:00')}>+ 시간 정하기</button>)}
            {!draft.date && <span className="muted">날짜 없이 언제든</span>}
          </div>

          <div className="ed-cats" role="radiogroup" aria-label="분류">
            {Object.keys(palette).map(c => (
              <button type="button" role="radio" key={c} aria-checked={category === c} style={{'--c': palette[c]} as React.CSSProperties}
                onClick={() => setDraft(d => ({...d, category: c, color: undefined}))}>
                <i aria-hidden="true" />{categoryLabel(c, categoryLabels)}
              </button>
            ))}
          </div>

          {draft.color && <div className="ed-color-override">
            <i style={{background: draft.color}} aria-hidden="true" />
            <span>이 항목에는 따로 지정한 색을 써요.</span>
            <button type="button" className="link" onClick={() => set('color', undefined)}>분류 색으로</button>
          </div>}

          <div className="ed-flags">
            <button type="button" aria-pressed={draft.priority === '높음'} onClick={() => set('priority', draft.priority === '높음' ? '보통' : '높음')}>중요</button>
            <button type="button" aria-pressed={!!draft.deadline} onClick={() => set('deadline', !draft.deadline)}>마감</button>
            <label className="month-choice">월간
              <select aria-label="월간 표시" value={draft.monthly === undefined ? 'auto' : draft.monthly ? 'show' : 'hide'}
                onChange={e => set('monthly', e.target.value === 'auto' ? undefined : e.target.value === 'show')}>
                <option value="auto">자동 ({inMonthView({...draft, monthly: undefined}) ? '표시' : '숨김'})</option>
                <option value="show">항상 표시</option>
                <option value="hide">항상 숨김</option>
              </select>
            </label>
            <button type="button" className="link ed-more-toggle" aria-expanded={details} onClick={() => setDetails(x => !x)}>{details ? '접기' : '더보기'}</button>
          </div>

          {details && (
            <div className="fields">
              <label>목록<input value={draft.list === '받은함' ? '기본 목록' : draft.list} onChange={e => set('list', e.target.value)} /></label>
              <label>태그<input value={draft.tags} placeholder="쉼표로 구분" onChange={e => set('tags', e.target.value)} /></label>
              <fieldset className="checks">
                <legend className="sr-only">표시</legend>
                <label><input type="checkbox" checked={!!draft.routine} onChange={e => set('routine', e.target.checked)} />일상 루틴</label>
              </fieldset>
              <label>이 항목 색
                <span className="color-row">
                  <input type="color" value={color} onChange={e => set('color', e.target.value)} />
                </span>
              </label>
              <div className="study">
                <span>공부 기록</span>
                <label><span className="sr-only">공부한 날짜</span><input type="date" aria-label="공부한 날짜" value={logDate} onChange={e => setLogDate(e.target.value)} /></label>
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
              </div>
              {draft.source && draft.source !== '직접 입력' && <p className="source">원문 · {draft.source}</p>}
            </div>
          )}

          {overnight && isNew && <p className="notice-box">다음 날 {end}까지예요. 자정을 기준으로 두 일정으로 나눠 저장해요.</p>}
          {(warnings.length > 0 || conflict || error) && (
            <div className="notice-box" role="alert">
              {warnings.map(w => <p key={w}>{w}</p>)}
              {conflict && <p>다른 일정과 시간이 겹쳐요. 기존 일정은 옮기지 않아요.</p>}
              {error && <p>{error}</p>}
            </div>
          )}

          <footer>
            {!isNew && <button type="button" className="danger ghost" disabled={busy} onClick={() => onDelete(draft)}>삭제</button>}
            <button type="button" className="ghost" onClick={leave}>취소</button>
            <button type="submit" className="primary" disabled={busy || !draft.title.trim()}>
              {conflict || warnings.length ? '확인하고 저장' : '저장'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
