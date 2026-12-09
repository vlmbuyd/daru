import React, {useMemo, useState} from 'react';
import {deadlineTime, addDays, longDate, minutes, shortDate, type Item} from '../domain';
import {routineIcon} from '../daily';
import {displayName} from '../profile';
import {isDue, reminder} from '../reminders';
import {byTime} from '../rules';
import {Icon} from './Icon';

type Props = {
  items: Item[]; day: string; minute: number; name?: string;
  onToggle: (x: Item) => void; onOpen: (x: Item) => void; onWeek: () => void;
};

export function ChatBrief({items, day, minute, name, onOpen, onToggle, onWeek}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [allDue, setAllDue] = useState(false);
  const headline = useMemo(() => reminder(items, day, minute), [items, day, minute]);
  const deadlines = useMemo(() => items.filter(x => x.kind !== 'note' && !x.done && x.date && isDue(x))
    .sort((a, b) => a.date.localeCompare(b.date) || (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00')), [items]);
  const next = useMemo(() => items.filter(x => x.kind !== 'note' && !x.done && !x.routine && !routineIcon(x) && !isDue(x) && x.time
    && (x.date > day || (x.date === day && minutes(x.time) + x.duration > minute)))
    .sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b)).slice(0, 3), [day, minute, items]);
  const when = (x: Item) => (x.date === day ? '오늘' : x.date === addDays(day, 1) ? '내일' : shortDate(x.date)) + (deadlineTime(x) ? ' ' + deadlineTime(x) : '');
  const renderRow = (x: Item) => {
    const late = isDue(x) && (x.date < day || (x.date === day && !!deadlineTime(x) && minutes(deadlineTime(x)) < minute));
    return <li key={x.id}>
      {isDue(x) && <input type="checkbox" aria-label={x.title + ' 마감 완료'} checked={x.done} onChange={() => onToggle(x)} />}
      <button type="button" onClick={() => onOpen(x)} title={x.title}>
        <span>{x.title}</span>
        <small className={late ? 'past' : x.date === day ? 'due-today' : ''}>{when(x)}{late && ' · 기한 지남'}</small>
      </button>
    </li>;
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
      <section aria-label="마감할 일">
        <h2>마감할 일 <span>{deadlines.length}</span></h2>
        {deadlines.length ? <ul>{(allDue ? deadlines : deadlines.slice(0, 4)).map(renderRow)}</ul> : <p>남은 마감이 없어요.</p>}
        {deadlines.length > 4 && <button className="more-deadlines" type="button" aria-expanded={allDue} onClick={() => setAllDue(v => !v)}>
          {allDue ? '접기' : '마감 ' + (deadlines.length - 4) + '건 더 보기'}
        </button>}
      </section>
      <section aria-label="다음 일정">
        <h2>다음 일정</h2>
        {next.length ? <ul>{next.map(renderRow)}</ul> : <p>예정된 약속이 없어요.</p>}
      </section>
    </div>
    <button className="brief-week" type="button" onClick={() => { setExpanded(false); onWeek(); }}>
      이번 주 일정 <Icon name="right" size={14} />
    </button>
  </aside>;
}
