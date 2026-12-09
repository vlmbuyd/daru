import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {CalendarMode} from '../domain';

const panelMinimum = 236;
const maximum = () => Math.max(panelMinimum, window.innerWidth - 420);
const automaticWidth = () => Math.min(290, Math.max(panelMinimum, Math.round(window.innerWidth * .21)));

/** Measure the available timetable itself so a docked month overview also counts. */
export function useDayCount(ref: React.RefObject<HTMLElement | null>, mode: CalendarMode, active: boolean) {
  const requested = mode === 'week' ? 7 : mode === '5day' ? 5 : 1;
  const [capacity, setCapacity] = useState(7);
  useLayoutEffect(() => {
    if (!active || requested === 1) return;
    const timeline = ref.current?.querySelector<HTMLElement>('.timeline');
    if (!timeline) return;
    const measure = () => {
      const w = timeline.clientWidth;
      // Re-render only when crossing a breakpoint during a drag.
      setCapacity(!w || w >= 610 ? 7 : w >= 420 ? 3 : 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(timeline);
    return () => observer.disconnect();
  }, [ref, active, requested]);
  return Math.min(requested, capacity);
}

/** Preview via a CSS property; commit preferences only once at the end of a gesture. */
export function PanelDivider({width, onChange}: {width?: number; onChange: (px: number) => void}) {
  const bar = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(maximum);
  const [preview, resize] = useState<number>();
  const cancel = useRef<(() => void) | null>(null);
  const current = Math.min(limit, preview ?? width ?? automaticWidth());
  const clamp = (value: number) => Math.min(limit, Math.max(panelMinimum, Math.round(value)));
  useLayoutEffect(() => {
    const parent = bar.current?.parentElement;
    parent?.style.setProperty('--task-width', current + 'px');
    return () => { parent?.style.removeProperty('--task-width'); };
  }, [current]);
  useEffect(() => {
    const update = () => { cancel.current?.(); setLimit(maximum()); };
    window.addEventListener('resize', update);
    return () => { window.removeEventListener('resize', update); cancel.current?.(); };
  }, []);
  function begin(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || cancel.current) return;
    event.preventDefault();
    bar.current?.focus({preventScroll:true});
    const value = (x: number) => clamp(current + event.clientX - x);
    const move = (e: PointerEvent) => resize(value(e.clientX));
    const up = (e: PointerEvent) => { end(); const next = value(e.clientX); if (next !== current) onChange(next); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } };
    const end = () => {
      cancel.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      window.removeEventListener('keydown', key, true);
      resize(undefined);
    };
    cancel.current = end;
    resize(current);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    window.addEventListener('keydown', key, true);
  }
  return <div ref={bar} className="panel-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label="할 일 패널 너비" title="끌거나 좌우 방향키로 너비를 조절하세요. 두 번 클릭하면 기본 너비로 돌아가요."
    aria-valuemin={panelMinimum} aria-valuemax={limit} aria-valuenow={current} aria-valuetext={current + '픽셀'}
    data-resizing={preview !== undefined || undefined} onPointerDown={begin}
    onDoubleClick={() => onChange(automaticWidth())} onKeyDown={e => {
      const step = e.shiftKey ? 48 : 16;
      const next = e.key === 'ArrowLeft' ? current + step : e.key === 'ArrowRight' ? current - step
        : e.key === 'Home' ? panelMinimum : e.key === 'End' ? limit : undefined;
      if (next === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      if (!cancel.current && current !== clamp(next)) onChange(clamp(next));
    }} />;
}
