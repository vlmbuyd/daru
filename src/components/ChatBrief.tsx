import React, {useMemo, useState} from 'react';
import {deadlineTime, addDays, longDate, minutes, shortDate, type Item} from '../domain';
import {routineIcon} from '../daily';
import {displayName} from '../profile';
import {isDue, reminder} from '../reminders';
import {byTime} from '../rules';
import {birthdayList, isBirthday} from '../birthdays';
import {BirthdayIcon, DaruObject} from './DaruObjects';
import {Icon} from './Icon';

type Props = {
  items: Item[]; day: string; minute: number; name?: string;
  onToggle: (x: Item) => void; onOpen: (x: Item) => void; onWeek: () => void;
};
type Group = 'due' | 'next' | 'tasks';

function timeLeft(mins: number) {
  const m = Math.abs(mins), hours = Math.floor(m / 60);
  return [hours && hours + '시간', m % 60 && m % 60 + '분'].filter(Boolean).join(' ');
}

export function briefTiming(x: Item, day: string, minute: number) {
  const due = isDue(x), start = deadlineTime(x);
  const date = x.date === day ? '오늘' : x.date === addDays(day, 1) ? '내일' : shortDate(x.date);
  const label = date + (start ? ' ' + start : '') + (due ? '까지' : '');
  const days = Math.round((Date.parse(x.date) - Date.parse(day)) / 86400000);
  const delta = start ? minutes(start) - minute : null;
  if (due && (days < 0 || (!days && delta !== null && delta < 0)))
    return {label, status: (days ? -days + '일' : timeLeft(delta!)) + ' 지남', late: true};
  if (days > 1) return {label, status: days + '일 뒤'};
  if (days > 0 || delta === null) return {label, status: ''};
  if (delta === 0) return {label, status: due ? '지금 마감' : '지금 시작'};
  if (delta < 0) return {label, status: delta + x.duration > 0 ? '진행 중' : '시간 지남'};
  return {label, status: timeLeft(delta) + (due ? ' 남음' : ' 뒤')};
}

export function ChatBrief({items, day, minute, name, onOpen, onToggle, onWeek}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState<Partial<Record<Group, boolean>>>({});
  const headline = useMemo(() => reminder(items, day, minute), [items, day, minute]);
  const {deadlines, next, tasks} = useMemo(() => {
    const open = items.filter(x => x.kind !== 'note' && !x.done && !!x.date && !isBirthday(x));
    const deadlines = open.filter(isDue).sort((a,b) => a.date.localeCompare(b.date)
      || (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00'));
    const plans = open.filter(x => !isDue(x) && (!x.routine && !routineIcon(x) || x.category === '개인 약속' || x.category === '회의'));
    const tasks = plans.filter(x => x.kind === 'task' && x.date === day).sort((a,b) =>
      Number(b.priority === '높음') - Number(a.priority === '높음') || byTime(a,b));
    const birthdays = birthdayList(items, day).filter(x => x.days <= 7).map(x => ({...x.item, date:x.date, done:false}));
    const next = [...birthdays, ...plans.filter(x => (x.kind === 'event' || x.date > day && x.time)
      && (x.date > day || (x.date === day && (!x.time || minutes(x.time) + x.duration > minute))))]
      .sort((a,b) => a.date.localeCompare(b.date) || Number(isBirthday(b)) - Number(isBirthday(a)) || byTime(a,b)).slice(0, 3);
    return {deadlines, next, tasks};
  }, [items, day, minute]);
  const section = (key: Group, title: string, rows: Item[], empty: string) => {
    const shown = showAll[key] ? rows : rows.slice(0, 3);
    return <section className={'brief-card brief-' + key} aria-label={title}>
      <h2><DaruObject kind={key === 'due' ? 'clock' : key === 'next' ? 'calendar' : 'check'} size={30}/>
        {title}{key !== 'next' && <span>{rows.length}</span>}
      </h2>
      {!rows.length && <p>{empty}</p>}
      {!!rows.length && <ul>{shown.map(x => {
        const timing = briefTiming(x, day, minute);
        return <li key={x.id}>
          {isBirthday(x) ? <BirthdayIcon size={19}/> : <input type="checkbox"
            aria-label={x.title + (key === 'due' ? ' 마감 완료' : ' 완료 처리')} checked={x.done} onChange={() => onToggle(x)} />}
          <button type="button" className="brief-item" onClick={() => onOpen(x)} title={x.title + ' 수정'} aria-label={x.title + ' 열기'}>
            <span>{x.title}</span>
            {(key !== 'tasks' || x.time) && <small>
              <time dateTime={x.date}>{timing.label}</time>
              {timing.status && <em className={timing.late ? 'past' : ''}>{timing.status}</em>}
            </small>}
          </button>
        </li>;
      })}</ul>}
      {rows.length > 3 && <button type="button" className="brief-more" aria-expanded={!!showAll[key]}
        onClick={() => setShowAll(v => ({...v, [key]:!v[key]}))}>{showAll[key] ? '접기' : (rows.length - 3) + '건 더 보기'}</button>}
    </section>;
  };
  return <aside className={'day-brief' + (expanded ? ' is-open' : '')} aria-label="마감과 다음 일정">
    <header>
      <time dateTime={day}>{longDate(day)}</time>
      <button type="button" className="brief-toggle" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
        마감 {deadlines.length}건 <Icon name={expanded ? 'close' : 'unfold'} size={15} />
      </button>
    </header>
    {headline && <button type="button" className="brief-sentence" onClick={() => onOpen(headline.first)}>
      {displayName(name)}{headline.text}
    </button>}
    <div className="brief-detail">
      {section('due', '마감할 일', deadlines, '남은 마감이 없어요.')}
      {section('next', '다음 일정', next, '예정된 약속이 없어요.')}
      {section('tasks', '오늘 남은 할 일', tasks, '오늘 남은 할 일이 없어요.')}
    </div>
    <button className="brief-week" type="button" onClick={() => { setExpanded(false); onWeek(); }}>
      이번 주 일정 <Icon name="right" size={14} />
    </button>
  </aside>;
}
