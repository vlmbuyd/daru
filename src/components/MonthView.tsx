import {CategoryIcon} from './CategoryIcon';
import {AnnualIcon, BirthdayIcon} from './DaruObjects';
import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {isDue, deadlineTime, addDays, longDate, today, weekday, type CategoryColors, type Item} from '../domain';
import {useSwipe} from '../swipe';
import {PriorityFlag, toneStyle} from './cards';
import {Icon} from './Icon';
import {isBirthday} from '../birthdays';

type Props = {
  drag?: import('../useDrag').Drag;
  month: string;
  anchor: string;
  items: Item[];
  palette: CategoryColors;
  onAgenda: (date: string) => void;
  onOpen: (item: Item) => void;
  onCreate: (date: string) => void;
  onToggleDone: (item: Item) => void;
  onMonthChange: (date: string) => void;
};

const VISIBLE_WEEKS = 6;
const weekStart = (date: string) => addDays(date, -weekday(date));

/** Keep one extra week at each edge so partial rows slide into view without blank space. */
export function MonthView({drag, month, anchor, items, palette, onAgenda, onCreate, onOpen, onToggleDone, onMonthChange}: Props) {
  const area = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(3);
  const [more, setMore] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [shift, setShift] = useState(0);
  const [scroll, setScroll] = useState<{anchor: string; start: string} | null>(null);
  const start = scroll?.anchor === anchor ? scroll.start : weekStart(month + '-01');
  const first = addDays(start, shift * 7);
  const displayedMonth = addDays(first, 20).slice(0, 7);
  const dateRows = useMemo(() => {
    const byDate = new Map<string, Item[]>();
    for (const item of items) {
      const rows = byDate.get(item.date) ?? [];
      rows.push(item);
      byDate.set(item.date, rows);
    }
    for (const rows of byDate.values()) {
      rows.sort((a, b) => Number(a.done) - Number(b.done) || Number(isBirthday(b)) - Number(isBirthday(a)) || (a.time || '99').localeCompare(b.time || '99'));
    }
    return byDate;
  }, [items]);

  useLayoutEffect(() => {
    // Button and keyboard jumps reset the Sunday at the top of the viewport.
    if (scroll?.anchor !== anchor) { setShift(0); setScroll(null); }
  }, [anchor]);

  useSwipe({
    area, axis: 'y', resetKey: anchor, enabled: !more, continuous: true, stride: 1, shift,
    unit: () => (viewport.current?.getBoundingClientRect().height || 600) / VISIBLE_WEEKS,
    onShift: setShift,
    onCommit: weeks => {
      const next = addDays(start, 7 * weeks);
      // The title follows the middle of the six-week window, even across New Year.
      const middle = addDays(next, 20);
      setScroll({anchor: middle, start: next});
      setShift(0);
      onMonthChange(middle);
    },
  });

  useLayoutEffect(() => {
    const grid = viewport.current;
    if (!grid) return;
    area.current = grid.closest('.calendar') ?? grid.parentElement;
    if (typeof ResizeObserver === 'undefined') return;
    const measure = () => setLimit(Math.max(1, Math.floor((grid.clientHeight / VISIBLE_WEEKS - 30) / 21)));
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    measure();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!more || !dialog.current) return;
    if (dialog.current.showModal) dialog.current.showModal();
    else dialog.current.open = true;
  }, [more]);

  const closeMore = () => {
    dialog.current?.close?.();
    setMore('');
  };
  const row = (x: Item) => (
    <div key={x.id} data-item-id={x.id} className={`m-entry${x.done ? ' is-done' : ''}`} style={toneStyle(x, palette)}>
      {isBirthday(x) ? <AnnualIcon item={x} size={14} /> : x.kind !== 'note' && <input type="checkbox" aria-label={`${x.title} 완료`} checked={x.done} onChange={() => onToggleDone(x)} />}
      <button type="button" className="m-item" title={`${deadlineTime(x)} ${x.title}`.trim()}
        onPointerDown={e => { if (!more && !isBirthday(x) && !x.google?.readOnly) drag?.begin(e,x,'move','panel'); }}
        aria-label={`${x.title} 수정`} onClick={() => { if (more) closeMore(); onOpen(x); }}>
        {isDue(x) && <b>마감 </b>}<PriorityFlag item={x} />{deadlineTime(x) && <span className="m-time">{deadlineTime(x)}</span>}<CategoryIcon item={x} />{x.title}
      </button>
    </div>
  );

  const t = today();
  return (
    <div className="month">
      <div role="grid" className="m-calendar" aria-label={`${displayedMonth.replace('-', '년 ')}월 달력`}>
        <div className="m-weekdays" role="row">
          {['일', '월', '화', '수', '목', '금', '토'].map(d => <div key={d} role="columnheader">{d}</div>)}
        </div>
        <div className="m-viewport" ref={viewport}>
          <div className="m-grid">
            {Array.from({length: VISIBLE_WEEKS + 2}, (_, week) => {
              const sunday = addDays(first, (week - 1) * 7);
              const buffer = week === 0 || week === VISIBLE_WEEKS + 1;
              return (
                <div className="m-week" role="row" key={sunday} aria-hidden={buffer || undefined}>
                  {Array.from({length: 7}, (_, day) => {
                    const date = addDays(sunday, day);
                    const rows = dateRows.get(date) ?? [];
                    const visible = rows.slice(0, rows.length > limit ? limit - 1 : limit);
                    const hidden = rows.length - visible.length;
                    const label = longDate(date);
                    return (
                      <div key={date} role="gridcell" data-date={date} inert={buffer}
                        className={`m-day${date.startsWith(displayedMonth) ? '' : ' is-outside'}${date === t ? ' is-today' : ''}`}
                        onClick={e => { if (e.target === e.currentTarget) onCreate(date); }}>
                        <div className="m-top">
                          <button type="button" className="m-date" aria-current={date === t ? 'date' : undefined} aria-label={`${label} 하루 보기, 표시 일정 ${rows.length}개`} onClick={() => onAgenda(date)}>
                            {date.endsWith('-01') && <span>{Number(date.slice(5, 7))}/</span>}{Number(date.slice(8))}
                          </button>
                          <button type="button" className="m-add" aria-label={`${label} 일정 추가`} title="일정 추가" onClick={() => onCreate(date)}>
                            <Icon name="plus" size={15} />
                          </button>
                        </div>
                        {visible.map(row)}
                        {hidden > 0 &&
                          <button type="button" className="m-more" aria-haspopup="dialog" aria-label={`${label} 일정 ${hidden}개 더 보기`} onClick={() => setMore(date)}>
                            +{hidden}개 더 보기
                          </button>}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {more && (
        <dialog className="m-list" ref={dialog} aria-label={`${longDate(more)} 일정`} onCancel={closeMore}
          onClick={e => {
            const r = e.currentTarget.getBoundingClientRect();
            if (e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) closeMore();
          }}>
          <header>
            <h2>{longDate(more)}</h2>
            <button type="button" className="icon-button" aria-label="일정 추가" onClick={() => { closeMore(); onCreate(more); }}><Icon name="plus" /></button>
            <button type="button" className="icon-button" aria-label="닫기" onClick={closeMore}><Icon name="close" /></button>
          </header>
          {(dateRows.get(more) ?? []).map(row)}
        </dialog>
      )}
    </div>
  );
}
