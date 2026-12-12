import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {
  addDays, blank, changeTime, clock, deadlineTime, endTime, layoutDay, longDate, minutes, nowMinutes, shortDate, today, weekdayName,
  type CategoryColors, type CategoryLabels, type Item,
} from '../domain';
import {isDailyPlan, routineIcon} from '../daily';
import {isDue} from '../reminders';
import {isBirthday} from '../birthdays';
import {byTime} from '../rules';
import {Icon} from './Icon';
import {AnnualIcon, BirthdayIcon} from './DaruObjects';
import {RoutineIcon} from './RoutineIcon';
import {DAY, NEXT_MORNING, inFold, type Fold, type Scale} from '../timeline';
import type {Drag} from '../useDrag';
import {CategoryTag, Flags, PriorityFlag, toneStyle} from './cards';
import {HOUR_MAX} from '../prefs';

type Props = {
  dates: string[];
  highlightIds?: string[];
  /** Extra days drawn off-screen on each side so a swipe can slide them in. */
  buffer: number;
  items: Item[];
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
  scale: Scale;
  fold: Fold;
  busy: boolean;
  ready: boolean;
  drag: Drag;
  selection?: Range;
  onCreate: (date: string, time: string, duration?: number, deadline?: boolean, selection?: Range) => void;
  onOpen: (item: Item) => void;
  onToggleDone: (item: Item) => void;
  onAgenda: (date: string) => void;
  taskDate?: string;
  taskCounts: ReadonlyMap<string, number>;
  onTaskDate: (date: string) => void;
  onNudge: (next: Item, before: Item, fromMorning: boolean) => void;
  onToggleFold: () => void;
  onFoldHours: (start: number, end: number) => void;
  onToggleMorning: () => void;
  onMeasure: (height: number) => void;
  onZoom: (hourHeight: number) => void;
};

const STEP = 15;
export type Range = {column: string; from: number; to: number; draft: Item};
type Place = {column: number; columns: number};
const columnStyle = ({column, columns}: Place) => ({
  left: `calc(${column * 100 / columns}% + 1px)`, width: `calc(${100 / columns}% - 3px)`,
});
/** The selected range, whichever way the pointer moved, at least one step long. */
const span = (r: Range) => {
  const start = Math.min(r.from, r.to), end = Math.max(r.from, r.to);
  return {start, end: Math.max(end, start + STEP)};
};

const hourLabel = (hour: number) => String(hour).padStart(2, '0');

/** Fold toggle and hours aligned with the start of the time grid. */
function FoldControl({fold, onToggleFold, onFoldHours}: Pick<Props, 'fold' | 'onToggleFold' | 'onFoldHours'>) {
  const [editing, edit] = useState<'start' | 'end' | null>(null);
  const [start, setStart] = useState(fold.start);
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { edit(null); trigger.current?.focus({preventScroll: true}); };
  useLayoutEffect(() => {
    if (editing) group.current?.querySelector<HTMLButtonElement>('.fold-choices [aria-pressed=true]')?.focus({preventScroll: true});
  }, [editing]);
  useEffect(() => {
    if (!editing) return;
    const dismiss = (e: Event) => { if (!group.current?.contains(e.target as Node)) edit(null); };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [editing]);
  const end = Math.max(start + 1, fold.end);
  const action = `${fold.start}시–${fold.end}시 ${fold.folded ? '펼치기' : '접기'}`;
  return (
    <div ref={group} className="fold-control" role="group" aria-label="시간대 접기"
      onKeyDown={e => {
        if (!editing) return;
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        e.stopPropagation();
      }}>
      <button type="button" className="fold-toggle" aria-pressed={fold.folded} aria-label={action} title={action}
        onClick={() => { edit(null); onToggleFold(); }}>
        <Icon name={fold.folded ? 'unfold' : 'fold'} size={20} />
      </button>
      <button type="button" ref={trigger} className="fold-hours" aria-expanded={!!editing} aria-haspopup="dialog"
        aria-label="접을 시간 변경" title={`접을 시간 변경 (${hourLabel(fold.start)}:00–${hourLabel(fold.end)}:00)`}
        onClick={() => { setStart(fold.start); edit(editing ? null : 'end'); }}>
        <Icon name="sliders" size={12} />
      </button>
      {editing && <div className="fold-picker" role="dialog" aria-label="접을 시간">
        <div className="fold-fields">
          <button type="button" aria-pressed={editing === 'start'} onClick={() => edit('start')}>시작 <b>{hourLabel(start)}:00</b></button>
          <span>–</span>
          <button type="button" aria-pressed={editing === 'end'} onClick={() => edit('end')}>종료 <b>{hourLabel(end)}:00</b></button>
        </div>
        <div className="fold-choices" role="group" aria-label={editing === 'start' ? '시작 시간' : '종료 시간'}
          onKeyDown={e => {
            const step = ({ArrowLeft: -1, ArrowRight: 1, ArrowUp: -6, ArrowDown: 6} as Record<string, number>)[e.key];
            if (!step) return;
            e.preventDefault();
            const keys = [...e.currentTarget.querySelectorAll('button')];
            const target = keys[keys.indexOf(e.target as HTMLButtonElement) + step];
            if (target && !target.disabled) target.focus();
          }}>
          {Array.from({length: 24}, (_, i) => i + (editing === 'start' ? 0 : 1)).map(h =>
            <button type="button" key={h} aria-label={`${h}시`} aria-pressed={h === (editing === 'start' ? start : end)}
              disabled={editing === 'end' && h <= start} onClick={() => {
                if (editing === 'start') { setStart(h); edit('end'); }
                else { onFoldHours(start, h); close(); }
              }}>{hourLabel(h)}</button>)}
        </div>
      </div>}
    </div>
  );
}

/**
 * The row above the hours keeps what must not be missed: deadlines, all-day events, birthdays and
 * tasks marked important. Ordinary tasks without a time wait in 오늘 할 일 on the panel instead.
 */
export const inLane = (x: Item) => isDue(x) || (!x.time && (x.kind !== 'task' || x.priority === '높음' || isBirthday(x)));

type LaneProps = Pick<Props, 'dates' | 'items' | 'palette' | 'busy' | 'ready' | 'drag' | 'onCreate' | 'onOpen' | 'onToggleDone'> & {
  due: boolean; days: string[]; currentDate: string; strip: React.CSSProperties;
};

/** The two rows scroll with the dates. Only the expanded day's list can scroll vertically. */
function AllDayLane({due, days, dates, currentDate, strip, items, palette, busy, ready, drag, onCreate, onOpen, onToggleDone}: LaneProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState('');
  const label = due ? '일정' : '할 일';
  const name = due ? '일정' : '시간 미정 할 일';
  const dragId = drag.view?.source === 'panel' ? undefined : drag.view?.id;
  const lane = due ? 'due' : 'task';
  const groups = new Map<string, Item[]>();
  for (const x of items) {
    if (due ? !inLane(x) : x.time || isDue(x)) continue;
    const list = groups.get(x.date) ?? [];
    list.push(x);
    groups.set(x.date, list);
  }
  const lines = collapsed ? 1 : Math.max(1, ...dates.map(d => {
    const count = groups.get(d)?.length ?? 0;
    return d === expanded && count > 2 ? Math.min(5, count + 1) : Math.min(2, count);
  }));
  const toggleLabel = `${label} 목록 ${collapsed ? '펼치기' : '접기'}`;
  return (
    <div className={`tl-lane is-${lane}${collapsed ? ' is-collapsed' : ''}`} role="group" aria-label={name}
      style={{'--lane-lines': lines} as React.CSSProperties}>
      <button className="tl-lane-label" type="button" aria-label={toggleLabel} title={toggleLabel}
        aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d={due ? 'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0' : 'M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Zm0 8 3 3 5-6'} />
        </svg>{label}
      </button>
      <div className="tl-viewport">
        <div className="tl-strip" style={strip}>
          {days.map(d => {
            const inView = dates.includes(d);
            const list = (groups.get(d) ?? []).sort((a, b) =>
              Number(b.id === dragId) - Number(a.id === dragId)
              || Number(isBirthday(b)) - Number(isBirthday(a)) || (deadlineTime(a) || '99').localeCompare(deadlineTime(b) || '99') || byTime(a, b));
            const more = list.length > 2;
            const open = more && expanded === d;
            const visible = more && !open ? list.slice(0, 1) : list;
            const action = `${shortDate(d)} ${label}`;
            return (
              <div key={d} className={`tl-lane-cell${d === currentDate ? ' is-today' : ''}${list.length ? ' has-items' : ''}`}
                inert={!inView} aria-hidden={!inView || undefined} data-allday-date={inView ? d : undefined} data-lane={lane}>
                <button type="button" className="tl-lane-add" disabled={!ready || busy} title={`${action} 추가`}
                  aria-label={`${action} 추가`} onClick={() => onCreate(d, '', undefined, due)}>
                  <Icon name="plus" size={13} />
                </button>
                {list.length > 0 && (collapsed ?
                  <button type="button" className="tl-lane-count" onClick={() => setCollapsed(false)}
                    aria-label={`${action} ${list.length}개 펼치기`}>{list.length}개</button>
                  : <>
                    <div className={`tl-lane-list${open ? ' is-expanded' : ''}`}>
                      {visible.map(x => {
                        const time = deadlineTime(x);
                        const title = time ? `${time} ${x.title}` : x.title;
                        return (
                          <div key={x.id} data-item-id={x.id} className={`tl-lane-card${x.priority === '높음' ? ' is-important' : ''}${x.done ? ' is-done' : ''}${x.id === dragId ? ' is-dragging' : ''}`}
                            style={toneStyle(x, palette)}>
                            {isBirthday(x) ? <AnnualIcon item={x} size={15} /> : <input type="checkbox" checked={x.done} disabled={busy} aria-label={`${title} 완료`}
                              onChange={() => onToggleDone(x)} />}
                            <button type="button" className="tl-lane-title" title={title} aria-label={`${title} 수정`} disabled={busy}
                              onPointerDown={e => { if (!isBirthday(x)) drag.begin(e, x, 'move', 'allday'); }} onClick={() => onOpen(x)}>
                              <PriorityFlag item={x} /><RoutineIcon item={x} />{time && <time>{isDue(x) ? '마감 ' : ''}{time} </time>}{x.title}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    {more && <button type="button" className="tl-lane-more" aria-expanded={open}
                      aria-label={open ? `${action} 줄이기` : `${action} ${list.length - 1}개 더 보기`}
                      onClick={() => setExpanded(open ? '' : d)}>
                      {open ? '줄이기' : <>+{list.length - 1}<span> 더 보기</span></>}
                    </button>}
                  </>)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Timeline(props: Props) {
  const {dates, items, palette, scale, fold, drag, busy, ready} = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<{minute: number; offset: number} | null>(null);
  const previous = useRef(scale);
  useEffect(() => {
    const changed=items.find(x=>props.highlightIds?.includes(x.id)&&x.time&&dates.includes(x.date));
    if(changed&&scrollRef.current) scrollRef.current.scrollTop=Math.max(0,scale.y(minutes(changed.time))-80);
  }, [props.highlightIds]);
  const [now, setNow] = useState(() => ({date: today(), minute: nowMinutes()}));
  const [scrollbar, setScrollbar] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow({date: today(), minute: nowMinutes()}), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // Open near the current time.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = Math.max(0, scale.y(Math.max(0, nowMinutes() - 90)));
  }, []);

  // Keep the point under the pointer (or the middle) still while zooming or folding.
  useLayoutEffect(() => {
    const el = scrollRef.current, before = previous.current;
    previous.current = scale;
    if (!el) return;
    if (scale.nextMorningOpen && !before.nextMorningOpen) {
      el.scrollTop = Math.max(0, scale.height - el.clientHeight);
      return;
    }
    if (before.hourHeight === scale.hourHeight && before.active === scale.active && before.fs === scale.fs && before.fe === scale.fe) return;
    const target = anchor.current ?? {minute: before.minute(el.scrollTop + el.clientHeight / 2), offset: el.clientHeight / 2};
    anchor.current = null;
    el.scrollTop = Math.max(0, scale.y(target.minute) - target.offset);
  }, [scale]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      setScrollbar(el.offsetWidth - el.clientWidth);
      props.onMeasure(el.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [props.onMeasure]);

  // Trackpad pinch arrives as ctrl+wheel in Chromium and as gesture events in Safari.
  const zoom = useRef({scale, onZoom: props.onZoom});
  zoom.current = {scale, onZoom: props.onZoom};
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let gestureBase = 0;
    const apply = (height: number, clientY: number) => {
      const {scale: current, onZoom} = zoom.current;
      const next = Math.min(HOUR_MAX, Math.max(Math.floor(current.minHourHeight), Math.round(height)));
      if (Math.max(next, current.minHourHeight) === current.hourHeight) return;
      const offset = clientY - el.getBoundingClientRect().top;
      anchor.current = {minute: current.minute(el.scrollTop + offset), offset};
      onZoom(next);
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      apply(zoom.current.scale.hourHeight * Math.exp(-e.deltaY * 0.01), e.clientY);
    };
    const gestureStart = (e: Event) => { e.preventDefault(); gestureBase = zoom.current.scale.hourHeight; };
    const gestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & {scale: number; clientY: number};
      apply(gestureBase * g.scale, g.clientY);
    };
    el.addEventListener('wheel', wheel, {passive: false});
    el.addEventListener('gesturestart', gestureStart);
    el.addEventListener('gesturechange', gestureChange);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('gesturestart', gestureStart);
      el.removeEventListener('gesturechange', gestureChange);
    };
  }, []);

  // Hour slots and the lane beside a card use the same snapped, scroll-aware range.
  const [activeRange, setRange] = useState<Range | null>(null);
  const range = activeRange ?? (props.selection && !items.some(x => x.id === props.selection!.draft.id) ? props.selection : null);
  const skipClick = useRef(false);
  const cancelRange = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRange.current?.(), []);
  function beginRange(e: React.PointerEvent<HTMLButtonElement>, columnDate: string, source?: Item) {
    skipClick.current = false;
    if ((!source && e.pointerType !== 'mouse') || e.button !== 0 || !ready || busy || drag.view || cancelRange.current) return;
    const column = e.currentTarget.closest<HTMLElement>('[data-col-date]');
    if (!column) return;
    e.stopPropagation();
    const el = scrollRef.current;
    const limit = scale.lastMinute;
    const minuteAt = (clientY: number) => {
      const m = scale.minute(clientY - column.getBoundingClientRect().top);
      return Math.min(limit, Math.max(0, m));
    };
    let from = Math.min(limit - STEP, Math.round(minuteAt(e.clientY) / STEP) * STEP);
    if (source) {
      const start = minutes(source.time) + (source.date === columnDate ? 0 : DAY);
      // Keep the first step inside the card, including at the bottom of short events.
      const finalStep = Math.floor((Math.min(start + source.duration, limit) - 1) / STEP) * STEP;
      from = Math.max(Math.floor(start / STEP) * STEP, Math.min(finalStep, from));
    }
    const startY = e.clientY;
    let current: Range = {column: columnDate, from, to: from + STEP, draft: blank(columnDate)};
    let moved = false, lastY = e.clientY, timer = 0;
    const update = (clientY: number) => {
      current = {...current, to: Math.round(minuteAt(clientY) / STEP) * STEP};
      setRange(current);
    };
    // Scroll while the pointer rests near the top or bottom edge.
    const edgeScroll = () => {
      if (el && moved) {
        const r = el.getBoundingClientRect();
        const delta = lastY < r.top + 28 ? -12 : lastY > r.bottom - 28 ? 12 : 0;
        if (delta) { el.scrollTop += delta; update(lastY); }
      }
      timer = window.requestAnimationFrame(edgeScroll);
    };
    const move = (ev: PointerEvent) => {
      lastY = ev.clientY;
      if (!moved && Math.abs(ev.clientY - startY) < 4) return;
      moved = true;
      update(ev.clientY);
    };
    const finish = (commit: boolean) => {
      cancelRange.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key, true);
      window.cancelAnimationFrame(timer);
      setRange(null);
      if (!moved && commit) return;
      skipClick.current = true;
      if (commit) {
        const {start, end} = span(current);
        props.onCreate(start >= DAY ? addDays(columnDate, 1) : columnDate, clock(start % DAY), Math.min(DAY, end - start), false, current);
      }
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
    e.preventDefault();
    cancelRange.current = cancel;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key, true);
    timer = window.requestAnimationFrame(edgeScroll);
  }

  function rangePreview(draft: Item, offset: number, place: Place) {
    if (!range) return null;
    const {start, end} = span(range);
    const minute = offset + minutes(draft.time);
    const part = scale.visible(minute, minute + draft.duration);
    if (!part) return null;
    const top = scale.y(part.start), height = Math.max(14, scale.y(part.end) - top - 2);
    return (
      <div key={draft.id} className="ev ev-new" style={{top, height, ...columnStyle(place)}} aria-hidden="true">
        <span className="ev-title">새 일정</span>
        <span className="ev-meta">{clock(start % DAY)}–{start < DAY && end > DAY && '다음 날 '}{clock(end % DAY)}</span>
      </div>
    );
  }

  const dragged = drag.view?.source === 'panel' ? null : drag.view;
  const withPreview = (list: Item[]) => {
    if (!dragged) return list;
    const rest = list.filter(x => x.id !== dragged.id);
    return dragged.item ? [...rest, dragged.item] : rest;
  };
  // Visible days plus `buffer` days on each side; the strip slides by --swipe-x.
  const all = [
    ...Array.from({length: props.buffer}, (_, i) => addDays(dates[0], i - props.buffer)),
    ...dates,
    ...Array.from({length: props.buffer}, (_, i) => addDays(dates[dates.length - 1], i + 1)),
  ];
  const inView = new Set(dates);
  const offscreen = (d: string) => inView.has(d) ? {} : {inert: true, 'aria-hidden': true as const};
  const strip = {
    gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))`,
    width: `${all.length / dates.length * 100}%`,
    transform: `translateX(calc(${-props.buffer / all.length * 100}% + var(--swipe-x, 0px)))`,
  };
  const lastDate = scale.nextMorningOpen ? addDays(all[all.length - 1], 1) : all[all.length - 1];
  const shown = withPreview(items).filter(x => x.kind !== 'note' && x.date >= all[0] && x.date <= lastDate);

  function nudge(e: React.KeyboardEvent, x: Item) {
    if (!e.altKey || !x.time) return;
    const step = 15;
    let next: Item;
    try {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const d = e.key === 'ArrowUp' ? -step : step;
        next = e.shiftKey
          ? changeTime(x, 'resize', x.date, minutes(x.time) + x.duration + d)
          : changeTime(x, 'move', x.date, minutes(x.time) + d);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        next = changeTime(x, 'move', addDays(x.date, e.key === 'ArrowLeft' ? -1 : 1), minutes(x.time));
      } else return;
    } catch {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    props.onNudge(next, x, !!e.currentTarget.closest('[data-next-date]'));
  }

  function timedCard(x: Item, place: Place, offset: number, columnDate: string) {
    const start = offset + minutes(x.time), end = start + x.duration;
    const limit = offset ? scale.lastMinute : DAY;
    const part = scale.visible(start, Math.min(end, limit));
    if (!part) return null;
    const top = scale.y(part.start), height = Math.min(scale.y(limit) - top, Math.max(18, scale.y(part.end) - top - 2));
    const label = offset ? `다음 날 ${x.title}` : x.title;
    const isDragging = dragged?.id === x.id;
    const compact = height < 38;
    const style = {...toneStyle(x, palette), top, height, ...columnStyle(place)};
    return (
      <div key={x.id} data-item-id={x.id} data-next-date={offset ? x.date : undefined} style={style}
        data-routine={!x.color && !!routineIcon(x) || undefined}
        className={`ev ev-${x.kind}${x.date === now.date ? ' is-current-date' : ''}${props.highlightIds?.includes(x.id) ? ' is-updated' : ''}${x.done ? ' is-done' : ''}${isDailyPlan(x) ? ' is-planned' : ''}${compact ? ' is-compact' : ''}${isDragging ? ' is-dragging' : ''}`}>
        <div className="ev-face">
          <button type="button" className="ev-body" title={x.title + "  " + x.time + "–" + endTime(x)} aria-label={`${label} 수정`} disabled={busy}
            onPointerDown={e => drag.begin(e, x, 'move', 'timeline')} onClick={() => props.onOpen(x)} onKeyDown={e => nudge(e, x)}>
            <span className="ev-title"><RoutineIcon item={x} />{x.title}{isDailyPlan(x) && <small>예정</small>}</span>
            <span className="ev-meta">{x.time}–{endTime(x)} <CategoryTag item={x} labels={props.categoryLabels} /><Flags item={x} /></span>
          </button>
          {x.kind !== 'note' && <input type="checkbox" className="ev-check" checked={x.done} disabled={busy}
            aria-label={`${label} 완료`} onChange={() => props.onToggleDone(x)} />}
          <span className="ev-grip ev-grip-top" aria-hidden="true" title="시작 시간 조절"
            onPointerDown={e => drag.begin(e, x, 'resize-start', 'timeline')} />
          {end <= limit && <span className="ev-grip ev-grip-bottom" aria-hidden="true" title="종료 시간 조절"
            onPointerDown={e => drag.begin(e, x, 'resize', 'timeline')} />}
        </div>
        <button type="button" className="ev-overlap" aria-label={`${label} 시간에 일정 추가`}
          title="클릭하면 같은 시간에 추가해요. 위아래로 끌어 시간을 정할 수 있어요."
          disabled={!ready || busy} onPointerDown={e => beginRange(e, columnDate, x)}
          onClick={e => {
            if (!e.detail || !skipClick.current) props.onCreate(x.date, x.time, x.duration);
          }} />
      </div>
    );
  }

  function timedItems(columnDate: string, offset: number) {
    const date = offset ? addDays(columnDate, 1) : columnDate;
    const list = shown.filter(x => x.date === date && x.time && (!offset || minutes(x.time) < NEXT_MORNING));
    let draft: Item | undefined;
    if (range?.column === columnDate) {
      const selected = span(range);
      const start = Math.max(offset, selected.start), end = Math.min(offset ? scale.lastMinute : DAY, selected.end);
      if (end > start) {
        draft = {...range.draft, date, time: clock(start - offset), duration: end - start};
        list.push(draft);
      }
    }
    const layout = layoutDay(list.filter(x => x.id !== dragged?.id));
    return list.map(x => {
      const place = layout.get(x.id) ?? {column: 0, columns: 1};
      return x === draft ? rangePreview(x, offset, place) : timedCard(x, place, offset, columnDate);
    });
  }

  const hours = Array.from({length: scale.lastMinute / 60}, (_, h) => h).filter(h => !scale.active || h < fold.start || h >= fold.end);
  const laneProps = {days: all, dates, currentDate: now.date, strip, items: shown, palette, busy, ready, drag,
    onCreate: props.onCreate, onOpen: props.onOpen, onToggleDone: props.onToggleDone};

  return (
    <div className={`timeline${range ? ' is-selecting' : ''}${drag.view ? ' is-moving' : ''}`} style={{'--hour': `${scale.hourHeight}px`, '--sbw': `${scrollbar}px`} as React.CSSProperties}>
      <div className="tl-head">
        <div className="tl-corner" />
        <div className="tl-viewport">
        <div className="tl-strip" style={strip}>
        {all.map(d => (
          <div key={d} {...offscreen(d)} className={`tl-day${d === now.date ? ' is-today' : ''}${[0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()) ? ' is-weekend' : ''}`}>
            <button type="button" className="day-link" aria-current={d === now.date ? 'date' : undefined} onClick={() => props.onTaskDate(d)} aria-pressed={d === props.taskDate} aria-label={`${longDate(d)} 할 일 보기`}>
              <span>{weekdayName(d)}</span><strong>{Number(d.slice(8))}</strong>
            </button>
            <span className="tl-task-count" aria-label={`미완료 ${props.taskCounts.get(d) ?? 0}개`}>
              <Icon name="check" size={12} /><span>{Math.min(props.taskCounts.get(d) ?? 0, 99)}{(props.taskCounts.get(d) ?? 0) > 99 ? '+' : ''}</span>
            </span>
          </div>
        ))}
        </div>
        </div>
      </div>
      <AllDayLane {...laneProps} due />

      <div className="tl-fold-dock">
        <FoldControl fold={fold} onToggleFold={props.onToggleFold} onFoldHours={props.onFoldHours} />
      </div>
      <div className="tl-scroll" ref={scrollRef} data-timeline-scroll="">
        <div className="tl-body" style={{height: scale.height}}>
          <div className="tl-gutter">
            {hours.map(h => h > 0 && <span key={h} className={`tl-hour${h >= 24 ? ' tl-next-hour' : ''}`} style={{top: scale.y(h * 60)}}>
              {clock(h % 24 * 60)}{h === 24 && <small>다음 날</small>}
            </span>)}
          </div>
          <div className="tl-viewport">
          <div className="tl-strip" style={strip}>
          {all.map(d => {
            const tomorrow = addDays(d, 1);
            const hidden = scale.active ? items.filter(x => x.date === d && inFold(x, fold) && !scale.visible(minutes(x.time), minutes(x.time) + x.duration)).length : 0;
            return (
              <div key={d} {...offscreen(d)} className={`tl-col${d === now.date ? ' is-today' : ''}${d === props.taskDate ? ' is-task-date' : ''}`} data-col-date={inView.has(d) ? d : undefined}>
                {hours.map(h => {
                  const date = h >= 24 ? tomorrow : d;
                  const hour = h % 24;
                  return <button key={h} type="button" tabIndex={-1} className={`slot${h >= 24 ? ' slot-next' : ''}`} data-testid={`slot-${d}-${h}`}
                    style={{top: scale.y(h * 60), height: scale.hourHeight}} aria-label={`${h >= 24 ? '다음 날 ' : ''}${shortDate(date)} ${hour}시 추가`} disabled={!ready}
                    onPointerDown={e => beginRange(e, d)}
                    onClick={e => {
                      if (e.detail && skipClick.current) return;
                      const r = e.currentTarget.getBoundingClientRect();
                      const lower = e.detail > 0 && r.height > 0 && e.clientY - r.top > r.height / 2;
                      props.onCreate(date, clock(hour * 60 + (lower ? 30 : 0)));
                    }} />;
                })}
                {scale.active &&
                  <button type="button" className="fold-band" style={{top: scale.y(scale.fs), height: scale.y(scale.fe) - scale.y(scale.fs)}} onClick={props.onToggleFold}
                    aria-label={`${fold.start}시–${fold.end}시 펼치기, 숨긴 일정 ${hidden}개`}>
                    <span>{fold.start}–{fold.end}시{hidden ? ` (${hidden})` : ''}</span>
                  </button>}
                {timedItems(d, 0)}
                {scale.nextMorningOpen && <div className="tl-next-items">{timedItems(d, DAY)}</div>}
                {d === now.date && scale.visible(now.minute, now.minute + 1) &&
                  <div className="now-line" style={{top: scale.y(now.minute)}} aria-hidden="true" />}
                {scale.nextMorningOpen && tomorrow === now.date && now.minute < NEXT_MORNING &&
                  <div className="now-line" style={{top: scale.y(DAY + now.minute)}} aria-hidden="true" />}
              </div>
            );
          })}
          </div>
          </div>
        </div>
      </div>
      <button type="button" className="tl-morning" aria-expanded={scale.nextMorningOpen} onClick={props.onToggleMorning}>
        <Icon name={scale.nextMorningOpen ? 'fold' : 'unfold'} size={14} />
        다음 날 00:00–03:00 {scale.nextMorningOpen ? '접기' : '펼치기'}
      </button>
    </div>
  );
}
