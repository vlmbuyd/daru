import React, {useMemo, useState} from 'react';
import {deadlineTime, addDays, longDate, minutes, shortDate, type Item} from '../domain';
import {routineIcon} from '../daily';
import {displayName} from '../profile';
import {isDue, reminder} from '../reminders';
import {byTime} from '../rules';
import {retrospective} from '../insights';
import {birthdayList, isBirthday} from '../birthdays';
import {BirthdayIcon, DaruObject} from './DaruObjects';
import {Icon} from './Icon';

type Props = {
  items: Item[]; day: string; minute: number; name?: string;
  onToggle: (x: Item) => void; onOpen: (x: Item) => void; onWeek: () => void;
};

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

type Tier = 'now' | 'today' | 'soon';
const TIERS: Record<Tier, {title: string; object: 'clock' | 'check' | 'calendar'; cls: string; empty: string}> = {
  now: {title: '지금 챙길 것', object: 'clock', cls: 'brief-now brief-due', empty: '지금 급하게 챙길 일은 없어요.'},
  today: {title: '오늘 남은 일', object: 'check', cls: 'brief-today brief-tasks', empty: '오늘 남은 일이 없어요.'},
  soon: {title: '다가오는 일', object: 'calendar', cls: 'brief-soon brief-next', empty: '일주일 안에 특별한 일정은 없어요.'},
};

/**
 * The home column, most urgent first: what needs you right now, the rest of
 * today, what's coming this week, then a look back at today and this week.
 */
export function ChatBrief({items, day, minute, name, onOpen, onToggle, onWeek}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState<Partial<Record<Tier, boolean>>>({});
  const headline = useMemo(() => reminder(items, day, minute), [items, day, minute]);
  const tiers = useMemo(() => {
    const open = items.filter(x => x.kind !== 'note' && !x.done && !!x.date && !isBirthday(x));
    const everyday = (x: Item) => !isDue(x) && x.priority !== '높음' && (x.routine || !!routineIcon(x)) && x.category !== '개인 약속' && x.category !== '회의';
    const tomorrow = addDays(day, 1), week = addDays(day, 7);
    const ended = (x: Item) => x.date === day && !!x.time && minutes(x.time) + x.duration <= minute && !isDue(x) && x.kind === 'event';
    const urgent = (x: Item) => {
      if (isDue(x)) return x.date <= tomorrow;
      if (x.date !== day) return false;
      if (x.priority === '높음') return true;
      if (!x.time) return false;
      const start = minutes(x.time) - minute;
      return start <= 180 && start + x.duration > 0;
    };
    const late = (x: Item) => x.date < day && (isDue(x) || x.kind === 'task');
    const now = open.filter(x => !everyday(x) && (urgent(x) || (late(x) && isDue(x))))
      .sort((a, b) => a.date.localeCompare(b.date) || (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00'));
    const taken = new Set(now.map(x => x.id));
    const today = open.filter(x => x.date === day && !taken.has(x.id) && !everyday(x) && !ended(x))
      .sort((a, b) => Number(b.priority === '높음') - Number(a.priority === '높음') || byTime(a, b));
    const birthdays = birthdayList(items, day).filter(x => x.days <= 7).map(x => ({...x.item, date: x.date, done: false}));
    const soon = [...birthdays, ...open.filter(x => x.date > day && x.date <= week && !taken.has(x.id) && !everyday(x)
      && (isDue(x) || x.kind === 'event' || x.priority === '높음' || !!x.time))]
      .sort((a, b) => a.date.localeCompare(b.date) || Number(isBirthday(b)) - Number(isBirthday(a)) || byTime(a, b));
    return {now, today, soon};
  }, [items, day, minute]);
  const recap = useMemo(() => lookBack(items, day), [items, day]);

  const section = (key: Tier, rows: Item[]) => {
    const t = TIERS[key], limit = key === 'soon' ? 4 : 3;
    const shown = showAll[key] ? rows : rows.slice(0, limit);
    return <section className={'brief-card ' + t.cls} aria-label={t.title}>
      <h2><DaruObject kind={t.object} size={key === 'now' ? 30 : 26}/>{t.title}<span>{rows.length || ''}</span></h2>
      {!rows.length && <p>{t.empty}</p>}
      {!!rows.length && <ul>{shown.map(x => {
        const timing = briefTiming(x, day, minute);
        return <li key={x.id}>
          {isBirthday(x) ? <BirthdayIcon size={19}/> : <input type="checkbox"
            aria-label={x.title + (isDue(x) ? ' 마감 완료' : ' 완료 처리')} checked={x.done} onChange={() => onToggle(x)} />}
          <button type="button" className="brief-item" onClick={() => onOpen(x)} title={x.title + ' 수정'} aria-label={x.title + ' 열기'}>
            <span>{x.title}</span>
            {(key !== 'today' || x.time || isDue(x)) && <small>
              <time dateTime={x.date}>{timing.label}</time>
              {timing.status && <em className={timing.late ? 'past' : ''}>{timing.status}</em>}
            </small>}
          </button>
        </li>;
      })}</ul>}
      {rows.length > limit && <button type="button" className="brief-more" aria-expanded={!!showAll[key]}
        onClick={() => setShowAll(v => ({...v, [key]: !v[key]}))}>{showAll[key] ? '접기' : (rows.length - limit) + '건 더 보기'}</button>}
    </section>;
  };
  return <aside className={'day-brief' + (expanded ? ' is-open' : '')} aria-label="마감과 다음 일정">
    <header>
      <time dateTime={day}>{longDate(day)}</time>
      <button type="button" className="brief-toggle" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
        챙길 것 {tiers.now.length}건 <Icon name={expanded ? 'close' : 'unfold'} size={15} />
      </button>
    </header>
    {headline && <button type="button" className="brief-sentence" onClick={() => onOpen(headline.first)}>
      {displayName(name)}{headline.text}
    </button>}
    <div className="brief-detail">
      {section('now', tiers.now)}
      {section('today', tiers.today)}
      {section('soon', tiers.soon)}
      <section className="brief-recap" aria-label="돌아보기">
        <h2>돌아보기</h2>
        <dl>{recap.map(r => <div key={r.label}><dt>{r.label}</dt><dd>{r.text}</dd></div>)}</dl>
      </section>
    </div>
    <button className="brief-week" type="button" onClick={() => { setExpanded(false); onWeek(); }}>
      이번 주 일정 <Icon name="right" size={14} />
    </button>
  </aside>;
}

/** Three plain lines: how today went, what this week was mostly about, what's next week. */
export function lookBack(items: Item[], day: string) {
  const monday = addDays(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const dates = (from: string, n: number) => Array.from({length: n}, (_, i) => addDays(from, i));
  const todayRun = retrospective(items, [day], day);
  const week = retrospective(items, dates(monday, 7), day);
  const quote = (t: string) => '‘' + (t.length > 16 ? t.slice(0, 15) + '…' : t) + '’';
  const lines: {label: string; text: string}[] = [];
  lines.push({label: '오늘', text: todayRun.completed
    ? `${todayRun.completed}개 끝냈어요${todayRun.highlights[0] ? ' · ' + quote(todayRun.highlights[0].title) : ''}`
    : '아직 끝낸 일이 없어요'});
  const focus = week.highlights.filter(x => x.days.size > 1 || x.timed + x.logged >= 60).slice(0, 2);
  lines.push({label: '이번 주', text: focus.length ? `주로 ${focus.map(x => quote(x.title)).join(', ')}에 시간을 썼어요`
    : week.completed ? `${week.completed}개를 마쳤어요` : '아직 기록이 적어요'});
  const nextMonday = addDays(monday, 7);
  const ahead = items.filter(x => x.date >= nextMonday && x.date <= addDays(nextMonday, 6) && !x.done && x.kind !== 'note' && !x.routine && !routineIcon(x));
  const key = ahead.find(isDue) ?? ahead.find(x => x.kind === 'event' || x.priority === '높음');
  lines.push({label: '다음 주', text: key ? `${quote(key.title)}${isDue(key) ? ' 마감' : ''} 포함 ${ahead.length}개가 있어요`
    : ahead.length ? `${ahead.length}개가 잡혀 있어요` : '아직 비어 있어요'});
  return lines;
}
