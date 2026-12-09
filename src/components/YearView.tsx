import React, {useMemo} from 'react';
import {
  addDays, longDate, monthDates, progressByDate, progressLevel, rangeProgress, streaks, today, weekday, yearDates,
  type Item, type Progress,
} from '../domain';

type Props = {
  year: string;
  items: Item[];
  onDay: (date: string) => void;
  onMonth: (month: string) => void;
};

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

const describe = (date: string, p: Progress) =>
  p.total ? `${longDate(date)} · 할 일 ${p.total}개 중 ${p.done}개 완료 (${p.rate}%)` : `${longDate(date)} · 할 일 없음`;

/** A year of completion at a glance: a contribution grass on top, twelve small months below. */
export function YearView({year, items, onDay, onMonth}: Props) {
  const t = today();
  const dates = useMemo(() => yearDates(year), [year]);
  const progressOf = useMemo(() => progressByDate(items), [items]);
  const total = rangeProgress(items, dates);
  const active = dates.filter(d => progressOf(d).done > 0).length;
  const run = streaks(dates, progressOf, t);

  // Weeks run Sunday to Saturday, like the month view; days outside the year stay blank.
  const start = addDays(dates[0], -weekday(dates[0]));
  const weeks = Math.ceil((weekday(dates[0]) + dates.length) / 7);
  const monthAt = new Map(Array.from({length: 12}, (_, i) => {
    const first = `${year}-${String(i + 1).padStart(2, '0')}-01`;
    return [Math.floor((weekday(dates[0]) + dates.indexOf(first)) / 7), i + 1] as const;
  }));

  const cell = (date: string, small = false) => {
    const p = progressOf(date);
    const outside = !date.startsWith(year);
    if (outside) return <span key={date} className="y-cell is-blank" aria-hidden="true" />;
    return (
      <button type="button" key={date} tabIndex={small ? 0 : -1}
        className={`y-cell lv-${progressLevel(p)}${date === t ? ' is-today' : ''}${date > t ? ' is-future' : ''}`}
        title={describe(date, p)} aria-label={`${describe(date, p)}, 아젠다 열기`} onClick={() => onDay(date)}>
        {small && <span>{Number(date.slice(8))}</span>}
      </button>
    );
  };

  return (
    <div className="year">
      <section className="y-card" aria-label={`${year}년 기록`}>
        <div className="y-summary">
          <div><span>완료율</span><strong>{total.total ? `${total.rate}%` : '—'}</strong><em>{total.done}/{total.total}</em></div>
          <div><span>실천한 날</span><strong>{active}일</strong></div>
          <div><span>연속 달성</span><strong>{run.current}일</strong><em>최고 {run.best}일</em></div>
        </div>
        <div className="y-grass-wrap">
          <div className="y-grass-months" style={{gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`}} aria-hidden="true">
            {Array.from({length: weeks}, (_, w) => <span key={w}>{monthAt.has(w) ? `${monthAt.get(w)}월` : ''}</span>)}
          </div>
          <div className="y-grass-body">
            <div className="y-grass-days" aria-hidden="true">
              {WEEK.map((d, i) => <span key={d}>{i % 2 ? d : ''}</span>)}
            </div>
            <div className="y-grass" style={{gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`}}>
              {/* The grid flows column by column, so each column is one week. */}
              {Array.from({length: weeks * 7}, (_, i) => cell(addDays(start, i)))}
            </div>
          </div>
          <div className="y-legend" aria-hidden="true">
            <span>할 일 없음</span><i className="y-cell lv-0" /><span>0%</span>
            {[1, 2, 3, 4, 5].map(l => <i key={l} className={`y-cell lv-${l}`} />)}<span>100%</span>
          </div>
        </div>
      </section>

      <div className="y-months">
        {Array.from({length: 12}, (_, i) => {
          const month = `${year}-${String(i + 1).padStart(2, '0')}`;
          const days = monthDates(month);
          const rows = Math.ceil((weekday(`${month}-01`) + days.filter(d => d.startsWith(month)).length) / 7);
          const p = rangeProgress(items, days.filter(d => d.startsWith(month)));
          return (
            <section key={month} className={`y-month${month === t.slice(0, 7) ? ' is-current' : ''}`} aria-label={`${i + 1}월`}>
              <button type="button" className="y-month-head" onClick={() => onMonth(month)} aria-label={`${i + 1}월 월간 보기${p.total ? `, 완료율 ${p.rate}%` : ''}`}>
                <strong>{i + 1}월</strong>
                {p.total > 0 && <span className={`lv-${progressLevel(p)}`}>{p.rate}%</span>}
              </button>
              <div className="y-month-grid">
                {WEEK.map(d => <span key={d} className="y-wd" aria-hidden="true">{d}</span>)}
                {days.slice(0, rows * 7).map(d => d.startsWith(month) ? cell(d, true) : <span key={d} className="y-cell is-blank" aria-hidden="true" />)}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
