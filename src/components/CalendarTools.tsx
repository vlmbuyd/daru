import {AnnualIcon, BirthdayIcon} from './DaruObjects';
import React, {useLayoutEffect, useMemo, useState} from 'react';
import {
  addDays, colorOf, endTime, inMonthView, longDate, monthDates, monthShift, rangeTitle,
  shortDate, today, visibleDates, type CategoryColors, type Item,
} from '../domain';
import {isDue, quietRoutine, commitment} from '../reminders';
import {byTime} from '../rules';
import {isDailyPlan} from '../daily';
import {RoutineIcon} from './RoutineIcon';
import {PendingReview, type ReviewProps} from './PendingReview';
import {Icon} from './Icon';
import {isBirthday, birthdaysNear} from '../birthdays';

// The available space also changes when the task list opens or closes.
export function useCompactCalendar(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const calendar = ref.current;
    if (!active || !calendar) return;
    const measure = () => setCompact((calendar.clientWidth || window.innerWidth) <= 855);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(calendar);
    return () => observer.disconnect();
  }, [ref, active]);
  return compact;
}

type MiniProps = {
  dates: string[]; items: Item[]; palette: CategoryColors;
  onSelect: (date: string) => void; onMonth?: (month: string) => void;
};

export function MiniCalendar({dates, items, palette, onSelect, onMonth, children}: React.PropsWithChildren<MiniProps>) {
  const base = dates[Math.floor(dates.length / 2)].slice(0, 7);
  const [browse, setBrowse] = useState({for: '', month: ''});
  const month = browse.for === dates[0] ? browse.month : base;
  const shift = (n: number) => setBrowse({for: dates[0], month: monthShift(month, n)});
  const markers = useMemo(() => {
    const days = new Map<string, Item[]>();
    for (const item of birthdaysNear(items, month)) {
      if (!item.date || !inMonthView(item)) continue;
      const day = days.get(item.date) ?? [];
      day.push(item);
      days.set(item.date, day);
    }
    return days;
  }, [items, month]);
  const title = rangeTitle('month', month + '-01');
  const now = today();
  return <div className="mini-cal" role="group" aria-label="작은 달력">
    <div className="mini-heading">
      {onMonth ? <button type="button" title="월간 보기" onClick={() => onMonth(month)}>{title}</button> : <strong>{title}</strong>}
      <button type="button" className="icon-button" aria-label="작은 달력 이전 달" onClick={() => shift(-1)}><Icon name="left" size={14} /></button>
      <button type="button" className="icon-button" aria-label="작은 달력 다음 달" onClick={() => shift(1)}><Icon name="right" size={14} /></button>
      {children}
    </div>
    <div className="mini-grid">
      {Array.from('일월화수목금토').map(d => <span key={d}>{d}</span>)}
      {monthDates(month).map(d => {
        const marked = markers.get(d) ?? [];
        return <button type="button" key={d} aria-current={d === now ? 'date' : undefined}
          aria-pressed={dates.includes(d)} className={d.startsWith(month) ? '' : 'outside'}
          aria-label={longDate(d) + ' 선택' + (marked.length ? ', 주요 일정 ' + marked.length + '건' : '')}
          onClick={() => { setBrowse({for: '', month: ''}); onSelect(d); }}>
          {Number(d.slice(8))}
          <span className="mini-dots">{marked.slice(0, 3).map(x => <i key={x.id} style={{background: colorOf(x, palette)}} />)}</span>
        </button>;
      })}
    </div>
  </div>;
}

export function CalendarSide(props: MiniProps & {onOpen: (item: Item) => void; overlay: boolean; onClose: () => void; onBirthdays?: () => void}) {
  const {items, dates, palette, overlay, onClose} = props;
  const rows = birthdaysNear(items, dates[0]).filter(x => dates.includes(x.date) && inMonthView(x)).sort(byTime);
  const closeLabel = overlay ? '작은 달력 닫기' : '작은 달력 접기';
  return <aside className={overlay ? 'cal-side mini-overlay' : 'cal-side'} aria-label="날짜와 주요 일정"
    onKeyDown={e => {
      if (overlay && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    }}>
    <MiniCalendar {...props}>
      <button type="button" className="icon-button mini-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}
        autoFocus={overlay}><Icon name={overlay ? 'close' : 'panel'} size={16} /></button>
    </MiniCalendar>
    {rows.length > 0 && <section className="mini-events"><h2>주요 일정</h2>
      {rows.map(x => <button key={x.id} type="button" className={x.done ? 'finished' : ''} onClick={() => props.onOpen(x)}>
        {isBirthday(x) ? <AnnualIcon item={x} size={15} /> : <i style={{background: colorOf(x, palette)}} />}<span><small>{shortDate(x.date)} {x.time}</small>{x.title}</span>
      </button>)}
    </section>}
    {props.onBirthdays && <button type="button" className="side-birthdays" onClick={props.onBirthdays}>
      <BirthdayIcon size={14} />챙길 날</button>}
  </aside>;
}

type AgendaProps = {
  hidden?: boolean;
  review?: ReviewProps;
  date: string; week: boolean; onWeek: (week: boolean) => void; onDate: (date: string) => void;
  items: Item[]; palette: CategoryColors; onOpen: (item: Item) => void; onToggle: (item: Item) => void;
  onCreate: (date: string) => void; onCalendar: (date: string) => void; onClose: () => void;
};

export function ChatSchedule({date, week, onWeek, onDate, items, palette, onOpen, onToggle, onCreate, onCalendar, onClose, review, hidden}: AgendaProps) {
  const dates = week ? visibleDates('week', date) : [date];
  const [showCompleted, setShowCompleted] = useState(false);
  const [showRoutines, setShowRoutines] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const list = birthdaysNear(items, date).filter(x => dates.includes(x.date) && x.kind !== 'note').sort(byTime)
    .map(item => ({item, quiet: quietRoutine(item)}));
  const go = (dir: number) => onDate(addDays(date, dir * dates.length));
  const rowsFor = (d: string) => list.filter(({item, quiet}) => item.date === d && (week
    ? !quiet && (showCompleted || !item.done) && (commitment(item) || inMonthView(item))
    : showRoutines || !quiet));
  const calendarLabel = showCalendar ? '달력 접기' : '달력 펼치기';
  return <aside className="chat-schedule" hidden={hidden} aria-label="채팅 일정 패널" onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
  }}>
    <header><h2>{week ? '주요 일정' : '일정'}</h2>
      <div className="seg-group" role="group" aria-label="일정 범위">
        <button type="button" aria-pressed={!week} onClick={() => onWeek(false)}>하루</button>
        <button type="button" aria-pressed={week} onClick={() => onWeek(true)}>주간</button>
      </div>
      {!week && <button type="button" className="icon-button" aria-label={calendarLabel} title={calendarLabel} aria-expanded={showCalendar}
        onClick={() => setShowCalendar(v => !v)}><Icon name="calendar" size={16} /></button>}
      <button type="button" className="icon-button" aria-label="일정 패널 닫기" onClick={onClose}><Icon name="close" size={16} /></button>
    </header>
    {!week && showCalendar && <MiniCalendar dates={dates} items={items} palette={palette} onSelect={d => { onDate(d); onWeek(false); }} />}
    <div className="agenda-nav">
      <button className="icon-button" type="button" aria-label="이전 기간" onClick={() => go(-1)}><Icon name="left" size={15} /></button>
      <button className="ghost small" type="button" onClick={() => onDate(today())}>{week ? '이번 주' : '오늘'}</button>
      <button className="icon-button" type="button" aria-label="다음 기간" onClick={() => go(1)}><Icon name="right" size={15} /></button>
      {week ? <strong>{shortDate(dates[0])} – {shortDate(dates[6])}</strong> : <label><input type="checkbox" checked={showRoutines} onChange={e => setShowRoutines(e.target.checked)} />루틴 포함</label>}
    </div>
    <div className="agenda-scroll" key={dates[0] + week}>
      {!week && review && dates.includes(today()) && <PendingReview {...review} rows={review.rows.filter(row => showRoutines || !quietRoutine(row.item))} />}
      {week && list.some(({item, quiet}) => !quiet && item.done && (commitment(item) || inMonthView(item))) &&
        <button type="button" className="agenda-completed link" aria-pressed={showCompleted} onClick={() => setShowCompleted(!showCompleted)}>
          {showCompleted ? '완료한 일정 숨기기' : '완료한 일정도 보기'}
        </button>}
      {week && !dates.some(d => rowsFor(d).length) && <p className="muted">남은 주요 일정이 없어요.</p>}
      {dates.map(d => {
        const day = list.filter(({item}) => item.date === d);
        const rows = rowsFor(d);
        if (week && !rows.length) return null;
        return <section key={d} aria-label={longDate(d)}>
          <div className="agenda-day"><button type="button" title="시간표 열기" onClick={() => onCalendar(d)}>{longDate(d)}</button>
            <button type="button" className="icon-button" aria-label={longDate(d) + ' 일정 추가'} onClick={() => onCreate(d)}><Icon name="plus" size={16} /></button>
          </div>
          {!rows.length && <p className="muted">{day.length ? '루틴 외에 잡힌 일정이 없어요.' : '일정이 없어요.'}</p>}
          {rows.map(({item: x, quiet}) => {
            const due = isDue(x);
            const time = isBirthday(x) ? '생일' : x.time ? x.time + '–' + endTime(x) : due ? '마감' : '시간 미정';
            const detail = (due && x.dueTime ? (x.time ? time + ' · ' : '') + x.dueTime + ' 마감' : time + (due && x.time ? ' 마감' : '')) + (isDailyPlan(x) ? ' 예정' : '');
            return <div key={x.id} className={`agenda-item${quiet ? ' is-routine' : ''}${x.done ? ' finished' : ''}`}>
              {isBirthday(x) ? <AnnualIcon item={x} size={16} /> : <input type="checkbox" aria-label={x.title + ' 완료'} checked={x.done} onChange={() => onToggle(x)} />}
              <button type="button" aria-label={x.title + ' 수정'} aria-description={detail} title={x.title + ' · ' + detail} onClick={() => onOpen(x)}>
                <span><RoutineIcon item={x} />{x.title}</span>
                <small>{quiet ? time : detail}</small>
              </button>
              <i aria-hidden="true" style={{background: colorOf(x, palette)}} />
            </div>;
          })}
        </section>;
      })}
    </div>
  </aside>;
}
