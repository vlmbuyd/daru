import React, {useLayoutEffect, useRef} from 'react';
import {endTime, longDate, today, type CategoryColors, type Item} from '../domain';
import {CategoryTag, Flags, kindLabel, toneStyle} from './cards';

type Props = {
  dates: string[];
  focus: string;
  items: Item[];
  palette: CategoryColors;
  busy: boolean;
  ready: boolean;
  onOpen: (item: Item) => void;
  onToggleDone: (item: Item) => void;
  onCreate: (date: string, time: string) => void;
};

/** A date-by-date list of the same records: time, title, category and state at a glance. */
export function AgendaView({dates, focus, items, palette, busy, ready, onOpen, onToggleDone, onCreate}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const t = today();

  useLayoutEffect(() => {
    const target = listRef.current?.querySelector<HTMLElement>(`[data-agenda-date="${focus}"]`);
    if (target && listRef.current) listRef.current.scrollTop = target.offsetTop - listRef.current.offsetTop;
  }, [focus]);

  return (
    <div className="agenda" ref={listRef}>
      {dates.map(date => {
        const rows = items.filter(x => x.date === date && x.kind !== 'note')
          .sort((a, b) => (a.time || '').localeCompare(b.time || '') || Number(a.done) - Number(b.done));
        return (
          <section key={date} data-agenda-date={date} className={`ag-day${date === t ? ' is-today' : ''}`} aria-label={longDate(date)}>
            <header>
              <h2>{longDate(date)}{date === t && <span className="today-pill">오늘</span>}</h2>
              <button type="button" className="ghost small" disabled={!ready} onClick={() => onCreate(date, '')} aria-label={`${longDate(date)} 추가`}>추가</button>
            </header>
            {rows.length ? (
              <ul>
                {rows.map(x => (
                  <li key={x.id} className={`ag-row${x.done ? ' is-done' : ''}`} style={toneStyle(x, palette)}>
                    <input type="checkbox" checked={x.done} disabled={busy} aria-label={`${x.title} 완료`} onChange={() => onToggleDone(x)} />
                    <span className="ag-time">{x.time ? `${x.time}–${endTime(x)}` : '종일'}</span>
                    <button type="button" className="ag-title" aria-label={`${x.title} 수정`} onClick={() => onOpen(x)}>
                      <span>{x.title}</span>
                    </button>
                    <span className="ag-meta"><CategoryTag item={x} />{x.kind === 'event' ? null : <span className="muted">{kindLabel[x.kind]}</span>}<Flags item={x} /></span>
                  </li>
                ))}
              </ul>
            ) : <p className="ag-empty">일정 없음</p>}
          </section>
        );
      })}
    </div>
  );
}
