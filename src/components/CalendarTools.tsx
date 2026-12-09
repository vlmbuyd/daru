import React, {useMemo, useState} from 'react';
import {
  addDays, colorOf, endTime, inMonthView, longDate, monthDates, monthShift, rangeTitle,
  shortDate, today, visibleDates, type CategoryColors, type Item,
} from '../domain';
import {byTime} from '../rules';
import {isDailyPlan} from '../daily';
import {Icon} from './Icon';

type MiniProps = {
  dates: string[]; items: Item[]; palette: CategoryColors;
  onSelect: (date: string) => void; onMonth?: (month: string) => void;
};

export function MiniCalendar({dates, items, palette, onSelect, onMonth}: MiniProps) {
  const base = dates[Math.floor(dates.length / 2)].slice(0, 7);
  const [browse, setBrowse] = useState({for: '', month: ''});
  const month = browse.for === dates[0] ? browse.month : base;
  const shift = (n: number) => setBrowse({for: dates[0], month: monthShift(month, n)});
  const markers = useMemo(() => {
    const days = new Map<string, Item[]>();
    for (const item of items) {
      if (!item.date || !inMonthView(item)) continue;
      const day = days.get(item.date) ?? [];
      day.push(item);
      days.set(item.date, day);
    }
    return days;
  }, [items]);
  const title = rangeTitle('month', month + '-01');
  const now = today();
  return <div className="mini-cal" role="group" aria-label="작은 달력">
    <div className="mini-heading">
      {onMonth ? <button type="button" title="월간 보기" onClick={() => onMonth(month)}>{title}</button> : <strong>{title}</strong>}
      <button type="button" className="icon-button" aria-label="작은 달력 이전 달" onClick={() => shift(-1)}><Icon name="left" size={14} /></button>
      <button type="button" className="icon-button" aria-label="작은 달력 다음 달" onClick={() => shift(1)}><Icon name="right" size={14} /></button>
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

export function CalendarSide(props: MiniProps & {onOpen: (item: Item) => void}) {
  const {items, dates, palette} = props;
  const rows = items.filter(x => dates.includes(x.date) && inMonthView(x)).sort(byTime);
  return <aside className="cal-side" aria-label="날짜와 주요 일정">
    <MiniCalendar {...props} />
    {rows.length > 0 && <section className="mini-events"><h2>주요 일정</h2>
      {rows.map(x => <button key={x.id} type="button" className={x.done ? 'finished' : ''} onClick={() => props.onOpen(x)}>
        <i style={{background: colorOf(x, palette)}} /><span><small>{shortDate(x.date)} {x.time}</small>{x.title}</span>
      </button>)}
    </section>}
  </aside>;
}

type AgendaProps = {
  date: string; week: boolean; onWeek: (week: boolean) => void; onDate: (date: string) => void;
  items: Item[]; palette: CategoryColors; onOpen: (item: Item) => void; onToggle: (item: Item) => void;
  onCreate: (date: string) => void; onCalendar: (date: string) => void; onClose: () => void;
};

export function ChatSchedule({date, week, onWeek, onDate, items, palette, onOpen, onToggle, onCreate, onCalendar, onClose}: AgendaProps) {
  const dates = week ? visibleDates('week', date) : [date];
  const [showRoutines, setShowRoutines] = useState(true);
  const list = items.filter(x => dates.includes(x.date) && x.kind !== 'note' && (showRoutines || !x.routine)).sort(byTime);
  const go = (dir: number) => onDate(addDays(date, dir * dates.length));
  return <aside className="chat-schedule" aria-label="채팅 일정 패널">
    <header><h2>일정</h2>
      <div className="seg-group" role="group" aria-label="일정 범위">
        <button type="button" aria-pressed={!week} onClick={() => onWeek(false)}>하루</button>
        <button type="button" aria-pressed={week} onClick={() => onWeek(true)}>주간</button>
      </div>
      <button type="button" className="icon-button" aria-label="일정 패널 닫기" onClick={onClose}><Icon name="close" size={16} /></button>
    </header>
    <MiniCalendar dates={dates} items={items} palette={palette} onSelect={d => { onDate(d); onWeek(false); }} />
    <div className="agenda-nav">
      <button className="icon-button" type="button" aria-label="이전 기간" onClick={() => go(-1)}><Icon name="left" size={15} /></button>
      <button className="ghost small" type="button" onClick={() => onDate(today())}>오늘</button>
      <button className="icon-button" type="button" aria-label="다음 기간" onClick={() => go(1)}><Icon name="right" size={15} /></button>
      <label><input type="checkbox" checked={showRoutines} onChange={e => setShowRoutines(e.target.checked)} />루틴 포함</label>
    </div>
    <div className="agenda-scroll" key={dates[0] + week}>
      {dates.map(d => {
        const rows = list.filter(x => x.date === d);
        return <section key={d}>
          <div className="agenda-day"><button type="button" title="시간표 열기" onClick={() => onCalendar(d)}>{longDate(d)}</button>
            <button type="button" className="icon-button" aria-label={longDate(d) + ' 일정 추가'} onClick={() => onCreate(d)}><Icon name="plus" size={16} /></button>
          </div>
          {!rows.length && <p className="muted">일정이 없어요.</p>}
          {rows.map(x => <div key={x.id} className={'agenda-item' + (x.done ? ' finished' : '')}>
            <input type="checkbox" aria-label={x.title + ' 완료'} checked={x.done} onChange={() => onToggle(x)} />
            <button type="button" aria-label={x.title + ' 수정'} onClick={() => onOpen(x)}>
              <span>{x.title}</span>
              <small>{x.time ? x.time + '–' + endTime(x) : '종일'}{x.deadline && ' 마감'}{isDailyPlan(x) && ' 예정'}</small>
            </button>
            <i style={{background: colorOf(x, palette)}} />
          </div>)}
        </section>;
      })}
    </div>
  </aside>;
}
