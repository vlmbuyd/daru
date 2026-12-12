import React from 'react';
import {colorOf, minutes, nowMinutes, today, type Item} from '../domain';
import {byTime} from '../rules';
import {isBirthday, birthdaysNear} from '../birthdays';
import {isDue, quietRoutine} from '../reminders';
import {AnnualIcon, BirthdayIcon} from './DaruObjects';

type Props = {
  compact?: boolean;
  items: Item[];
  name?: string;
  onToggle?: (item: Item) => void;
  onOpen?: (item: Item) => void;
  onAsk: (prompt: string) => void;
  starters: string[];
};

function greeting(minute: number) {
  if (minute < 5 * 60) return '늦은 시간까지 수고 많아요';
  if (minute < 11 * 60) return '좋은 아침이에요';
  if (minute < 17 * 60) return '안녕하세요';
  return '좋은 저녁이에요';
}

/** Today's things worth a card: no meals or sleep, nothing already over. */
export function todayCards(items: Item[], day = today(), minute = nowMinutes()) {
  const mine = birthdaysNear(items, day).filter(x => x.date === day && x.kind !== 'note' && !quietRoutine(x));
  const left = mine.filter(x => !x.done && !(x.kind === 'event' && !isDue(x) && x.time && minutes(x.time) + x.duration <= minute)).sort(byTime);
  return {left, done: mine.filter(x => x.done).length};
}

/**
 * The start of each day in the 플롭 tab: a greeting and today's plan as cards,
 * before any of today's messages. Earlier days stay behind "이전 대화 보기".
 */
export function DaruToday({compact, items, name, onOpen, onToggle, onAsk, starters}: Props) {
  const minute = nowMinutes();
  const {left, done} = todayCards(items, today(), minute);
  const who = name ? (name.endsWith('님') ? name : name + '님') : '';
  const shown = left.slice(0, 5);
  const due = left.filter(isDue);
  const next = left.find(x => x.time && minutes(x.time) > minute);
  const plan = due.length ? '오늘 마감이 ' + due.length + '건 있어요.'
    : next ? '다음 일정은 ' + next.time + '에 시작해요.'
    : left.length ? '오늘은 이 일들을 챙겨 볼게요.' : done ? '오늘 할 일을 모두 마쳤어요.' : '오늘은 일정이 비어 있어요.';
  return <>
    <li className="today-hello">
      <div className="hello-line">{who && who + ', '}{greeting(minute)}.</div>
      <div className="hello-summary">{plan}</div>
    </li>
    <li className="today-plan">
      {!compact && shown.length > 0 && <ul className="today-cards" aria-label="오늘 할 일">
        {shown.map((x, i) => <li key={x.id} style={{'--i': i, '--c': colorOf(x)} as React.CSSProperties}>
          <button type="button" onClick={() => onOpen?.(x)} aria-label={x.title + ' 열기'}>
            {isBirthday(x) ? <AnnualIcon item={x} size={16} /> : <i aria-hidden="true" />}
            <time>{x.time || (x.kind === 'task' ? '할 일' : '하루 종일')}</time>
            <span>{x.title}</span>
          </button>
          {onToggle && !isBirthday(x) && <input type="checkbox" checked={x.done} onChange={() => onToggle(x)} aria-label={x.title + ' 카드에서 완료'}/>}
        </li>)}
        {left.length > shown.length && <li className="today-more" style={{'--i': shown.length} as React.CSSProperties}>
          <button type="button" onClick={() => onAsk('오늘 남은 일 전부 알려 줘')}>{left.length - shown.length}개 더 보기</button>
        </li>}
      </ul>}
    </li>
    <li className="agent-chips today-chips">{starters.slice(0,3).map(s => <button type="button" key={s} onClick={() => onAsk(s)}>{s}</button>)}</li>
  </>;
}
