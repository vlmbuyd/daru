import React, {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {addDays, clock, minutes, monthDates, monthShift, nowMinutes, rangeTitle, today, validDate} from '../domain';
import {Icon} from './Icon';
import {hapticStep} from '../haptics';

type Props = {label: string; value: string; onChange: (value: string) => void};
type PanelProps = {label: string; initial: string; choose: (next: string) => void};
const two = (n: number) => String(n).padStart(2, '0');
const wrap = (n: number, limit: number) => (n % limit + limit) % limit;
const isClock = (s: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Ignore tiny trackpad movement and limit the steps from one momentum burst. */
function useWheelStep<T extends HTMLElement>(step: (direction: number) => boolean) {
  const ref = useRef<T>(null);
  const change = useRef(step);
  change.current = step;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let sum = 0, last = -Infinity, changed = -Infinity;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (el.tagName === 'INPUT' && el !== document.activeElement) return;
      e.preventDefault();
      e.stopPropagation();
      const now = performance.now();
      if (now - last > 150 || sum * e.deltaY < 0) sum = 0;
      last = now;
      if (now - changed < 55) return;
      sum += e.deltaMode ? Math.sign(e.deltaY) * 28 : e.deltaY;
      if (Math.abs(sum) < 28) return;
      const dir = Math.sign(sum);
      sum = 0;
      if (!change.current(dir)) return;
      changed = now;
      hapticStep();
    };
    el.addEventListener('wheel', wheel, {passive: false});
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return ref;
}

function shiftMonth(value: string, delta: number) {
  const month = monthShift(value.slice(0, 7), delta);
  const last = addDays(monthShift(month, 1) + '-01', -1).slice(-2);
  return month + '-' + two(Math.min(Number(last), Number(value.slice(-2))));
}

function Calendar({label, initial, choose}: PanelProps) {
  const now = today();
  const [cursor, setCursor] = useState(initial || now);
  const month = cursor.slice(0, 7);
  const focusDay = useRef(false);
  const turn = (d: number) => { setCursor(prev => shiftMonth(prev, d)); return true; };
  const ref = useWheelStep<HTMLDivElement>(d => {
    focusDay.current = !!document.activeElement?.hasAttribute('data-current');
    return turn(d);
  });
  useLayoutEffect(() => {
    if (focusDay.current) ref.current?.querySelector<HTMLElement>('[data-current]')?.focus({preventScroll:true});
    focusDay.current = false;
  }, [cursor]);
  function key(e: React.KeyboardEvent) {
    const delta = ({ArrowDown:7, ArrowUp:-7, ArrowLeft:-1, ArrowRight:1} as Record<string, number>)[e.key];
    if (!delta && e.key !== 'PageUp' && e.key !== 'PageDown' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter') { choose(cursor); return; }
    focusDay.current = true;
    if (delta) setCursor(addDays(cursor, delta));
    else turn(e.key === 'PageDown' ? 1 : -1);
  }
  return <div className="sp-calendar" ref={ref}>
    <div className="sp-heading">
      <button type="button" aria-label="이전 달" onClick={() => turn(-1)}><Icon name="left" size={15} /></button>
      <strong aria-live="polite">{rangeTitle('month', cursor)}</strong>
      <button type="button" aria-label="다음 달" onClick={() => turn(1)}><Icon name="right" size={15} /></button>
    </div>
    <div className="sp-grid" onKeyDown={key}>
      {Array.from('일월화수목금토').map(d => <span key={d}>{d}</span>)}
      {monthDates(month).map(d => <button type="button" key={d} aria-label={d} aria-pressed={d === initial}
        aria-current={d === now ? 'date' : undefined} data-current={d === cursor ? '' : undefined}
        className={d.startsWith(month) ? '' : 'outside'} tabIndex={d === cursor ? 0 : -1}
        onClick={() => choose(d)}>{Number(d.slice(-2))}</button>)}
    </div>
    <div className="sp-bottom">
      <button type="button" onClick={() => choose('')}>{label} 지우기</button>
      <button type="button" className="is-accent" onClick={() => choose(now)}>오늘</button>
    </div>
  </div>;
}

function Dial({label, n, max, change}: {label: string; n: number; max: number; change: (value: number) => void}) {
  const move = (delta: number) => { change(wrap(n + delta, max)); return true; };
  const ref = useWheelStep<HTMLDivElement>(move);
  function key(e: React.KeyboardEvent) {
    const delta = ({ArrowUp:1, ArrowDown:-1, PageUp:5, PageDown:-5} as Record<string, number>)[e.key];
    if (!delta && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    e.stopPropagation();
    if (delta) move(delta);
    else change(e.key === 'Home' ? 0 : max - 1);
  }
  return <div className="sp-dial" ref={ref}>
    <span>{label}</span>
    {[-2, -1, 0, 1, 2].map(offset => offset === 0 ?
      <div key={offset} role="spinbutton" aria-label={label} aria-valuemin={0} aria-valuemax={max - 1}
        aria-valuenow={n} tabIndex={0} data-current="" onKeyDown={key}>{two(n)}</div> :
      <button key={offset} type="button" tabIndex={-1} aria-label={two(wrap(n + offset, max)) + label}
        onClick={() => move(offset)}>{two(wrap(n + offset, max))}</button>)}
  </div>;
}

function Time({initial, choose}: PanelProps) {
  const [time, setTime] = useState(() => initial ? minutes(initial) : nowMinutes());
  const hour = Math.floor(time / 60), minute = time % 60;
  return <div className="sp-time" onKeyDown={e => {
    if (e.key === 'Enter' && (e.target as HTMLElement).getAttribute('role') === 'spinbutton') {
      e.preventDefault();
      e.stopPropagation();
      choose(clock(time));
    }
  }}>
    <div className="sp-dials">
      <Dial label="시" n={hour} max={24} change={h => setTime(h * 60 + minute)} />
      <span aria-hidden="true">:</span>
      <Dial label="분" n={minute} max={60} change={m => setTime(hour * 60 + m)} />
    </div>
    <div className="sp-quarters">{[0, 15, 30, 45].map(m =>
      <button type="button" key={m} onClick={() => setTime(hour * 60 + m)} aria-pressed={minute === m}>{two(m)}분</button>)}</div>
    <div className="sp-bottom">
      <button type="button" onClick={() => setTime(nowMinutes())}>현재 시각</button>
      <button type="button" className="is-accent" onClick={() => choose(clock(time))}>{clock(time)} 적용</button>
    </div>
  </div>;
}

function Picker({label, value, onChange, date}: Props & {date: boolean}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const valid = date ? validDate : isClock;
  const initial = valid(value) ? value : '';
  const invalid = !!draft && !valid(draft);
  function set(next: string) {
    setDraft(null);
    onChange(next);
  }
  function adjust(delta: number) {
    if (!initial) return false;
    set(date ? addDays(initial, delta) : clock(wrap(minutes(initial) + delta, 1440)));
    return true;
  }
  const input = useWheelStep<HTMLInputElement>(adjust);
  useLayoutEffect(() => {
    input.current?.setCustomValidity(invalid ? (date ? '날짜를 연-월-일로 적어 주세요.' : '시각을 00:00부터 23:59 사이로 적어 주세요.') : '');
  }, [invalid, date]);
  function close() {
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  useLayoutEffect(() => {
    const panel = pop.current, anchor = root.current;
    if (!open || !panel || !anchor) return;
    panel.showPopover?.();
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const w = panel.offsetWidth, h = panel.offsetHeight;
      const y = rect.bottom + 6 + h <= window.innerHeight - 8 ? rect.bottom + 6 : rect.top - h - 6;
      panel.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8)) + 'px';
      panel.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + 'px';
    };
    place();
    panel.querySelector<HTMLElement>('[data-current]')?.focus({preventScroll:true});
    const outside = (e: Event) => { if (!anchor.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      if (panel.isConnected) panel.hidePopover?.();
    };
  }, [open]);
  const Panel = date ? Calendar : Time;
  return <span className={'schedule-picker ' + (date ? 'sp-date-field' : 'sp-time-field')} ref={root} onKeyDown={e => {
    if (e.key === 'Escape' && (open || draft !== null) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      if (open) close();
      else setDraft(null);
    }
  }}>
    <input type="text" ref={input} aria-label={label} aria-invalid={invalid} value={draft ?? value}
      placeholder={date ? 'YYYY-MM-DD' : 'HH:mm'} autoComplete="off" inputMode="numeric" maxLength={date ? 10 : 5}
      onFocus={e => e.currentTarget.select()} onBlur={() => { if (draft === '') set(''); }}
      onChange={e => {
        const typed = e.currentTarget.value;
        const next = date ? typed.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') : typed.replace(/^(\d\d)(\d\d)$/, '$1:$2');
        if (valid(next)) set(next);
        else setDraft(typed);
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.altKey)) {
          e.preventDefault(); e.stopPropagation();
          if (invalid) e.currentTarget.reportValidity();
          else setOpen(true);
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault(); e.stopPropagation();
          adjust((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? (date ? 7 : 15) : 1));
        }
      }} />
    <button type="button" className="sp-trigger" ref={trigger} aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label={label + (date ? ' 달력 열기' : label.endsWith('시각') ? ' 선택' : ' 시각 선택')} onClick={() => setOpen(v => !v)}>
      <Icon name={date ? 'calendar' : 'clock'} size={15} />
    </button>
    {open && <div ref={pop} popover={typeof HTMLElement.prototype.showPopover === 'function' ? 'manual' : undefined}
      id={id} className="schedule-pop" role="group" aria-label={label + ' 선택기'}>
      <Panel initial={initial} label={label} choose={next => { set(next); close(); }} />
    </div>}
  </span>;
}

export function DatePicker(props: Props) { return <Picker {...props} date />; }
export function TimePicker(props: Props) { return <Picker {...props} date={false} />; }
