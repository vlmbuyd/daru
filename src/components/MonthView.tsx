import React, {useLayoutEffect, useRef, useState} from 'react';
import {inMonthView, longDate, monthDates, progressByDate, progressLevel, today, type CategoryColors, type Item} from '../domain';
import {toneStyle} from './cards';

type Props = {
  month: string;
  items: Item[];
  palette: CategoryColors;
  onAgenda: (date: string) => void;
  onOpen: (item: Item) => void;
};

/** Important appointments and deadlines only; routines and ordinary tasks stay in other views. */
export function MonthView({month, items, palette, onAgenda, onOpen}: Props) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(3);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const cell = grid.querySelector<HTMLElement>('.m-day');
      if (cell) setLimit(Math.max(1, Math.floor((cell.clientHeight - 36) / 21)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    measure();
    return () => observer.disconnect();
  }, []);

  const t = today();
  const progressOf = progressByDate(items);
  return (
    <div className="month" ref={gridRef} role="grid" aria-label={`${month.replace('-', '년 ')}월 달력`}>
      <div className="m-weekdays" role="row">
        {['일', '월', '화', '수', '목', '금', '토'].map(d => <div key={d} role="columnheader">{d}</div>)}
      </div>
      <div className="m-grid">
        {monthDates(month).map(date => {
          const rows = items.filter(x => x.date === date && inMonthView(x))
            .sort((a, b) => Number(a.done) - Number(b.done) || (a.time || '99').localeCompare(b.time || '99'));
          const others = items.filter(x => x.date === date && !inMonthView(x) && !x.done).length;
          const visible = rows.slice(0, rows.length > limit || (others && rows.length >= limit) ? limit - 1 : limit);
          const hidden = rows.length - visible.length;
          const p = progressOf(date);
          const done = p.total > 0 ? `, 할 일 ${p.total}개 중 ${p.done}개 완료` : '';
          return (
            <div key={date} role="gridcell"
              className={`m-day${date.startsWith(month) ? '' : ' is-outside'}${date === t ? ' is-today' : ''}`}>
              <div className="m-top">
                <button type="button" className="m-date" aria-label={`${longDate(date)} 아젠다 열기, 표시 일정 ${rows.length}개${done}`} onClick={() => onAgenda(date)}>
                  {Number(date.slice(8))}
                </button>
                {p.total > 0 && (
                  <span className={`m-rate lv-${progressLevel(p)}`} title={`할 일 ${p.total}개 중 ${p.done}개 완료`} aria-hidden="true">
                    {p.rate}%
                  </span>
                )}
              </div>
              {p.total > 0 && (
                <span className={`rate-bar lv-${progressLevel(p)}`} aria-hidden="true"><i style={{width: `${p.rate}%`}} /></span>
              )}
              {visible.map(x => (
                <button type="button" key={x.id} className={`m-item${x.done ? ' is-done' : ''}`} style={toneStyle(x, palette)}
                  aria-label={`${x.title} 수정`} onClick={() => onOpen(x)}>
                  {x.deadline && <b>마감 </b>}{x.priority === '높음' && <b>! </b>}{x.time && <span className="m-time">{x.time}</span>}{x.title}
                </button>
              ))}
              {(hidden > 0 || others > 0) &&
                <button type="button" className="m-more" aria-label={`${longDate(date)} 나머지 ${hidden + others}개 아젠다에서 보기`} onClick={() => onAgenda(date)}>
                  {hidden ? `+${hidden + others}개 더보기` : `할 일 ${others}개`}
                </button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
