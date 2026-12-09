import React from 'react';
import {colorOf, minutes, nowMinutes, today, type Item} from '../domain';
import {byTime} from '../rules';
import {isBirthday} from '../birthdays';
import {everyday} from './TaskPanel';
import {BirthdayIcon} from './DaruObjects';

type Props = {
  items: Item[];
  name?: string;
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
  const mine = items.filter(x => x.date === day && x.kind !== 'note' && !everyday(x));
  const left = mine.filter(x => !x.done && !(x.kind === 'event' && x.time && minutes(x.time) + x.duration <= minute)).sort(byTime);
  return {left, done: mine.filter(x => x.done).length};
}

/**
 * The start of each day in the 다루 tab: a greeting and today's plan as cards,
 * before any of today's messages. Earlier days stay behind "이전 대화 보기".
 */
export function DaruToday({items, name, onOpen, onAsk, starters}: Props) {
  const minute = nowMinutes();
  const {left, done} = todayCards(items, today(), minute);
  const who = name ? (name.endsWith('님') ? name : name + '님') : '';
  const shown = left.slice(0, 5);
  const plan = left.length
    ? `오늘 남은 일이 ${left.length}개 있어요.${done ? ` 벌써 ${done}개는 끝냈어요!` : ''}`
    : done ? `오늘 할 일을 ${done}개 모두 끝냈어요. 잘했어요!` : '오늘은 따로 잡힌 일이 없어요. 하고 싶은 걸 말해 주면 정리해 둘게요.';
  return <>
    <li className="msg msg-agent today-hello">
      <p className="msg-text">{greeting(minute)}{who && `, ${who}`}! 오늘은 어떤 일을 해 볼까요?</p>
    </li>
    <li className="msg msg-agent today-plan">
      <p className="msg-text">{plan}</p>
      {shown.length > 0 && <ul className="today-cards" aria-label="오늘 할 일">
        {shown.map((x, i) => <li key={x.id} style={{'--i': i, '--c': colorOf(x)} as React.CSSProperties}>
          <button type="button" onClick={() => onOpen?.(x)} aria-label={x.title + ' 열기'}>
            {isBirthday(x) ? <BirthdayIcon size={16} /> : <i aria-hidden="true" />}
            <time>{x.time || (x.kind === 'task' ? '할 일' : '하루 종일')}</time>
            <span>{x.title}</span>
          </button>
        </li>)}
        {left.length > shown.length && <li className="today-more" style={{'--i': shown.length} as React.CSSProperties}>
          <button type="button" onClick={() => onAsk('오늘 남은 일 전부 알려 줘')}>{left.length - shown.length}개 더 보기</button>
        </li>}
      </ul>}
    </li>
    <li className="agent-chips today-chips">{starters.map(s => <button type="button" key={s} onClick={() => onAsk(s)}>{s}</button>)}</li>
  </>;
}
