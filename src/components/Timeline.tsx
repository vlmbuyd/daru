import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {
  addDays, changeTime, clock, endTime, layoutDay, longDate, minutes, nowMinutes, progressByDate, progressLevel, shortDate, today, weekdayName,
  type CategoryColors, type Item,
} from '../domain';
import {Icon} from './Icon';
import {FOLD_HEIGHT, inFold, type Fold, type Scale} from '../timeline';
import type {Drag} from '../useDrag';
import {CategoryTag, Flags, toneStyle} from './cards';
import {HOUR_MAX, HOUR_MIN} from '../prefs';

type Props = {
  dates: string[];
  /** Extra days drawn off-screen on each side so a swipe can slide them in. */
  buffer: number;
  items: Item[];
  palette: CategoryColors;
  scale: Scale;
  fold: Fold;
  busy: boolean;
  ready: boolean;
  drag: Drag;
  onCreate: (date: string, time: string, duration?: number) => void;
  onOpen: (item: Item) => void;
  onToggleDone: (item: Item) => void;
  onAgenda: (date: string) => void;
  onNudge: (next: Item, before: Item) => void;
  onToggleFold: () => void;
  onZoom: (hourHeight: number) => void;
};

const ALLDAY_LIMIT = 2;
const STEP = 15;
type Range = {date: string; from: number; to: number};
/** The selected range, whichever way the pointer moved, at least one step long. */
const span = (r: Range) => {
  const start = Math.min(r.from, r.to), end = Math.max(r.from, r.to);
  return {start, end: Math.max(end, start + STEP)};
};

export function Timeline(props: Props) {
  const {dates, items, palette, scale, fold, drag, busy, ready} = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<{minute: number; offset: number} | null>(null);
  const previous = useRef(scale);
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
    if (!el || (before.hourHeight === scale.hourHeight && before.active === scale.active)) return;
    const target = anchor.current ?? {minute: before.minute(el.scrollTop + el.clientHeight / 2), offset: el.clientHeight / 2};
    anchor.current = null;
    el.scrollTop = Math.max(0, scale.y(target.minute) - target.offset);
  }, [scale]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setScrollbar(el.offsetWidth - el.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  // Trackpad pinch arrives as ctrl+wheel in Chromium and as gesture events in Safari.
  const zoom = useRef({scale, onZoom: props.onZoom});
  zoom.current = {scale, onZoom: props.onZoom};
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let gestureBase = 0;
    const apply = (height: number, clientY: number) => {
      const {scale: current, onZoom} = zoom.current;
      const next = Math.round(Math.min(HOUR_MAX, Math.max(HOUR_MIN, height)));
      if (next === current.hourHeight) return;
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

  // Press on an empty slot and drag up or down to create an item for that range.
  const [range, setRange] = useState<Range | null>(null);
  const skipClick = useRef(false);
  function beginRange(e: React.PointerEvent<HTMLButtonElement>, date: string) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !ready || busy) return;
    const column = e.currentTarget.parentElement!;
    const el = scrollRef.current;
    const minuteAt = (clientY: number) => {
      const m = scale.minute(clientY - column.getBoundingClientRect().top);
      return Math.min(1440, Math.max(0, m));
    };
    const from = Math.min(1440 - STEP, Math.round(minuteAt(e.clientY) / STEP) * STEP);
    const startY = e.clientY;
    let current: Range = {date, from, to: from + STEP};
    let moved = false, lastY = e.clientY, timer = 0;
    const update = (clientY: number) => {
      current = {date, from, to: Math.round(minuteAt(clientY) / STEP) * STEP};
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
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key, true);
      window.cancelAnimationFrame(timer);
      setRange(null);
      if (!moved) return;
      skipClick.current = true;
      window.setTimeout(() => { skipClick.current = false; }, 0);
      if (commit) {
        const {start, end} = span(current);
        props.onCreate(date, clock(start), end - start);
      }
    };
    const up = () => finish(true);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
    e.preventDefault();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key, true);
    timer = window.requestAnimationFrame(edgeScroll);
  }

  function rangePreview(d: string) {
    if (!range || range.date !== d) return null;
    const {start, end} = span(range);
    const top = scale.y(start), height = Math.max(14, scale.y(end) - top - 2);
    return (
      <div className="ev ev-new" style={{top, height, left: 1, width: 'calc(100% - 3px)'}} aria-hidden="true">
        <span className="ev-title">새 일정</span>
        <span className="ev-meta">{clock(start)}–{clock(end)}</span>
      </div>
    );
  }

  const dragged = drag.view;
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
  const shown = withPreview(items).filter(x => x.kind !== 'note' && all.includes(x.date));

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
    props.onNudge(next, x);
  }

  function timedCard(x: Item, place: {column: number; columns: number}) {
    const start = minutes(x.time), end = start + x.duration;
    const part = scale.visible(start, end);
    if (!part) return null;
    const top = scale.y(part.start), height = Math.max(18, scale.y(part.end) - top - 2);
    const isDragging = dragged?.id === x.id;
    const width = isDragging ? 100 : 100 / place.columns;
    const left = isDragging ? 0 : place.column * width;
    const compact = height < 38;
    const style = {...toneStyle(x, palette), top, height, left: `calc(${left}% + 1px)`, width: `calc(${width}% - 3px)`};
    return (
      <div key={x.id} data-item-id={x.id} style={style}
        className={`ev ev-${x.kind}${x.done ? ' is-done' : ''}${compact ? ' is-compact' : ''}${isDragging ? ' is-dragging' : ''}`}>
        <button type="button" className="ev-body" aria-label={`${x.title} 수정`} disabled={busy}
          onPointerDown={e => drag.begin(e, x, 'move', 'timeline')} onClick={() => props.onOpen(x)} onKeyDown={e => nudge(e, x)}>
          <span className="ev-title">{x.title}</span>
          <span className="ev-meta">{x.time}–{endTime(x)} <CategoryTag item={x} /><Flags item={x} /></span>
        </button>
        {x.kind === 'task' && <input type="checkbox" className="ev-check" checked={x.done} disabled={busy}
          aria-label={`${x.title} 완료`} onChange={() => props.onToggleDone(x)} />}
        <span className="ev-grip ev-grip-top" aria-hidden="true" title="시작 시간 조절"
          onPointerDown={e => drag.begin(e, x, 'resize-start', 'timeline')} />
        <span className="ev-grip ev-grip-bottom" aria-hidden="true" title="종료 시간 조절"
          onPointerDown={e => drag.begin(e, x, 'resize', 'timeline')} />
      </div>
    );
  }

  const hours = Array.from({length: 24}, (_, h) => h).filter(h => !scale.active || h < fold.start || h >= fold.end);
  const progressOf = progressByDate(items);
  const alldayRows = Math.min(ALLDAY_LIMIT, Math.max(1, ...all.map(d => shown.filter(x => x.date === d && !x.time).length)));

  return (
    <div className="timeline" style={{'--hour': `${scale.hourHeight}px`, '--sbw': `${scrollbar}px`, '--allday-rows': alldayRows} as React.CSSProperties}>
      <div className="tl-head">
        <div className="tl-corner">
          <button type="button" className="fold-toggle" aria-pressed={fold.folded}
            aria-label={`${fold.start}시–${fold.end}시 ${fold.folded ? '펼치기' : '접기'}`} title={`새벽 ${fold.start}–${fold.end}시 ${fold.folded ? "펼치기" : "접기"}`}
            onClick={props.onToggleFold}>
            <Icon name={fold.folded ? 'unfold' : 'fold'} size={15} />
          </button>
        </div>
        <div className="tl-allday-label">종일</div>
        <div className="tl-viewport">
        <div className="tl-strip" style={strip}>
        {all.map(d => {
          const p = progressOf(d);
          return (
            <div key={d} {...offscreen(d)} className={`tl-day${d === now.date ? ' is-today' : ''}${[0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()) ? ' is-weekend' : ''}`}>
              <button type="button" className="day-link" onClick={() => props.onAgenda(d)}
                aria-label={`${longDate(d)} 아젠다 열기${p.total ? `, 할 일 ${p.total}개 중 ${p.done}개 완료` : ''}`}>
                <span>{weekdayName(d)}</span><strong>{Number(d.slice(8))}</strong>
              </button>
              <span className={`day-rate${p.total ? '' : ' is-empty'}`} aria-hidden="true" title={p.total ? `할 일 ${p.total}개 중 ${p.done}개 완료` : undefined}>
                <span className={`rate-bar lv-${progressLevel(p)}`}><i style={{width: `${p.rate}%`}} /></span>
                <em>{p.rate}%</em>
              </span>
            </div>
          );
        })}
        {all.map(d => {
          const list = shown.filter(x => x.date === d && !x.time).sort((a, b) => Number(a.done) - Number(b.done));
          const visible = list.slice(0, list.length > ALLDAY_LIMIT ? ALLDAY_LIMIT - 1 : ALLDAY_LIMIT);
          return (
            <div key={d} {...offscreen(d)} className="tl-allday" data-allday-date={inView.has(d) ? d : undefined}>
              {visible.map(x => (
                <div key={x.id} className={`chip${x.done ? ' is-done' : ''}${dragged?.id === x.id ? ' is-dragging' : ''}`} style={toneStyle(x, palette)}>
                  <button type="button" aria-label={`${x.title} 수정`} disabled={busy}
                    onPointerDown={e => drag.begin(e, x, 'move', 'allday')} onClick={() => props.onOpen(x)}>
                    {x.title}
                  </button>
                </div>
              ))}
              {list.length > visible.length &&
                <button type="button" className="chip-more" onClick={() => props.onAgenda(d)} aria-label={`${shortDate(d)} 종일 항목 ${list.length}개 보기`}>
                  +{list.length - visible.length}
                </button>}
              <button type="button" className="tl-allday-add" aria-label={`${shortDate(d)} 종일 추가`} disabled={!ready} onClick={() => props.onCreate(d, '')} />
            </div>
          );
        })}
        </div>
        </div>
      </div>

      <div className="tl-scroll" ref={scrollRef} data-timeline-scroll="">
        <div className="tl-body" style={{height: scale.height}}>
          <div className="tl-gutter">
            {hours.map(h => h > 0 && <span key={h} className="tl-hour" style={{top: scale.y(h * 60)}}>{clock(h * 60)}</span>)}
          </div>
          <div className="tl-viewport">
          <div className="tl-strip" style={strip}>
          {all.map(d => {
            const list = shown.filter(x => x.date === d && x.time);
            const layout = layoutDay(list.filter(x => x.id !== dragged?.id));
            const hidden = scale.active ? items.filter(x => x.date === d && inFold(x, fold) && !scale.visible(minutes(x.time), minutes(x.time) + x.duration)).length : 0;
            return (
              <div key={d} {...offscreen(d)} className={`tl-col${d === now.date ? ' is-today' : ''}`} data-col-date={inView.has(d) ? d : undefined}>
                {hours.map(h => (
                  <button key={h} type="button" tabIndex={-1} className="slot" data-testid={`slot-${d}-${h}`}
                    style={{top: scale.y(h * 60), height: scale.hourHeight}} aria-label={`${shortDate(d)} ${h}시 추가`} disabled={!ready}
                    onPointerDown={e => beginRange(e, d)}
                    onClick={e => {
                      if (skipClick.current) return;
                      const r = e.currentTarget.getBoundingClientRect();
                      const lower = e.detail > 0 && r.height > 0 && e.clientY - r.top > r.height / 2;
                      props.onCreate(d, clock(h * 60 + (lower ? 30 : 0)));
                    }} />
                ))}
                {scale.active &&
                  <button type="button" className="fold-band" style={{top: scale.y(fold.start * 60), height: FOLD_HEIGHT}} onClick={props.onToggleFold}
                    aria-label={`${fold.start}시–${fold.end}시 펼치기, 숨긴 일정 ${hidden}개`}>
                    {fold.start}–{fold.end}시{hidden ? ` · ${hidden}개` : ''}
                  </button>}
                {list.map(x => timedCard(x, layout.get(x.id) ?? {column: 0, columns: 1}))}
                {rangePreview(d)}
                {d === now.date && scale.visible(now.minute, now.minute + 1) &&
                  <div className="now-line" style={{top: scale.y(now.minute)}} aria-hidden="true" />}
              </div>
            );
          })}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
