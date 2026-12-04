import React, {useEffect, useRef, useState} from 'react';
import {
  categories, categoryName, clock, colorOf, inMonthView, longDate, minutes, timeRange, validDate, overlaps, today, validate,
  type CategoryColors, type Item,
} from '../domain';

type Props = {
  draft: Item;
  isNew: boolean;
  items: Item[];
  palette: CategoryColors;
  warnings: string[];
  busy: boolean;
  onSave: (item: Item) => void;
  onDelete: (item: Item) => void;
  onClose: () => void;
};

/** Edit dialog. Title first; everything else is one click away. */
export function Editor({draft: initial, isNew, items, palette, warnings: initialWarnings, busy, onSave, onDelete, onClose}: Props) {
  const [draft, setDraft] = useState(initial);
  const [warnings, setWarnings] = useState(initialWarnings);
  const [details, setDetails] = useState(initialWarnings.length > 0 || !isNew);
  const [error, setError] = useState('');
  const [logDate, setLogDate] = useState(today());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const composedAt = useRef(0);

  useEffect(() => {
    titleRef.current?.focus();
    titleRef.current?.select();
  }, []);

  const set = <K extends keyof Item>(key: K, value: Item[K]) => {
    setDraft(d => ({...d, [key]: value}));
    setError('');
    if (key === 'date' || key === 'time') setWarnings([]);
  };

  const conflict = overlaps(draft, items);
  const start = draft.time ? minutes(draft.time) : 0;
  const end = draft.time ? clock(Math.min(1440, start + draft.duration)) : '';
  const color = colorOf(draft, palette);

  function setEnd(value: string) {
    if (!draft.time || !value) return;
    let span = (value === '00:00' ? 1440 : minutes(value)) - start;
    if (span <= 0) span += 1440;
    setDraft(d => ({...d, duration: Math.min(1440, Math.max(15, span))}));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Enter that only finishes Hangul composition must not save (Safari sends it after compositionend).
    if (composing.current || Date.now() - composedAt.current < 60) return;
    const next = {...draft, title: draft.title.trim()};
    if (next.time && !next.date) { setError('시간이 있으면 날짜도 골라 주세요.'); setDetails(true); return; }
    if (minutes(next.time || '00:00') + next.duration > 1440 && next.time) { setError('다음 날로 넘어가는 일정은 아직 저장할 수 없어요. 종료 시간을 조정해 주세요.'); setDetails(true); return; }
    try { validate([next]); } catch (err) { setError((err as Error).message); return; }
    onSave(next);
  }

  function trapFocus(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing && !composing.current) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const nodes = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])')];
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  const summary = draft.date
    ? `${validDate(draft.date) ? longDate(draft.date) : draft.date} ${draft.time && end ? timeRange(draft.time, end) : '시간 미정'}`
    : draft.kind === 'note' ? '메모' : '날짜 없음';

  return (
    <div className="backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title" ref={dialogRef} onKeyDown={trapFocus}>
        <h2 id="editor-title" className="sr-only">{isNew ? '새 항목' : '항목 수정'}</h2>
        <form onSubmit={submit}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; composedAt.current = Date.now(); }}>
          <label className="title-field">
            <span className="sr-only">제목</span>
            <input ref={titleRef} required maxLength={2000} value={draft.title} placeholder="제목"
              onChange={e => set('title', e.target.value)} />
          </label>
          <div className="when-row">
            <span className="swatch" style={{background: color}} aria-hidden="true" />
            <span>{summary}</span>
            <button type="button" className="link" aria-expanded={details} onClick={() => setDetails(x => !x)}>
              {details ? '간단히' : '날짜·세부 설정'}
            </button>
          </div>

          {details && (
            <div className="fields">
              <label>종류
                <select value={draft.kind} onChange={e => set('kind', e.target.value as Item['kind'])}>
                  <option value="task">할 일</option><option value="event">일정</option><option value="note">메모</option>
                </select>
              </label>
              <label>날짜<input type="date" value={draft.date} onChange={e => set('date', e.target.value)} /></label>
              <label>시작<input type="time" step={900} value={draft.time} disabled={!draft.date}
                onChange={e => set('time', e.target.value)} /></label>
              <label>종료<input type="time" step={900} value={end} disabled={!draft.time} onChange={e => setEnd(e.target.value)} /></label>
              <label>분류
                <select value={categoryName(draft.category)} onChange={e => setDraft(d => ({...d, category: e.target.value === '미분류' ? undefined : e.target.value, color: undefined}))}>
                  {Object.keys(categories).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label>이 항목 색
                <span className="color-row">
                  <input type="color" value={color} onChange={e => set('color', e.target.value)} />
                  {draft.color && <button type="button" className="link" onClick={() => set('color', undefined)}>분류 색으로</button>}
                </span>
              </label>
              <label>목록<input value={draft.list} onChange={e => set('list', e.target.value)} /></label>
              <label>태그<input value={draft.tags} placeholder="쉼표로 구분" onChange={e => set('tags', e.target.value)} /></label>
              <fieldset className="checks">
                <legend className="sr-only">표시</legend>
                <label><input type="checkbox" checked={draft.priority === '높음'} onChange={e => set('priority', e.target.checked ? '높음' : '보통')} />중요</label>
                <label><input type="checkbox" checked={!!draft.deadline} onChange={e => set('deadline', e.target.checked)} />마감</label>
                <label><input type="checkbox" checked={!!draft.routine} onChange={e => set('routine', e.target.checked)} />루틴·반복</label>
                <label><input type="checkbox" checked={inMonthView(draft)} onChange={e => set('monthly', e.target.checked)} />월간에 표시</label>
              </fieldset>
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

          {(warnings.length > 0 || conflict || error) && (
            <div className="notice-box" role="alert">
              {warnings.map(w => <p key={w}>{w}</p>)}
              {conflict && <p>다른 일정과 시간이 겹쳐요. 기존 일정은 옮기지 않아요.</p>}
              {error && <p>{error}</p>}
            </div>
          )}

          <footer>
            {!isNew && <button type="button" className="danger ghost" disabled={busy} onClick={() => onDelete(draft)}>삭제</button>}
            <button type="button" className="ghost" onClick={onClose}>취소</button>
            <button type="submit" className="primary" disabled={busy || !draft.title.trim()}>
              {conflict || warnings.length ? '확인하고 저장' : '저장'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
