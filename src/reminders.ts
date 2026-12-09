import {deadlineTime, isDue, addDays, inMonthView, koreanTime, minutes, mondayOf, nowMinutes, shortDate, today, weekdayName, type Item} from './domain';
import {birthdaysNear} from './birthdays';
import {byTime} from './rules';

export {isDue};
const name = (x: Item) => x.title.replace(/\s+/g, ' ').trim();
const briefName = (x: Item) => name(x).length > 36 ? name(x).slice(0, 35) + '…' : name(x);
const when = (x: Item) => deadlineTime(x) ? koreanTime(deadlineTime(x)) + ' ' : '';

/** Only the current week's outstanding commitments. A timed meeting ends, an unfinished deadline stays due. */
export function weekAhead(items: Item[], date = today(), clock = nowMinutes()) {
  const end = addDays(mondayOf(date), 6);
  return birthdaysNear(items, date).filter(x => !x.done && x.kind !== 'note' && x.date >= date && x.date <= end
    && (isDue(x) || inMonthView(x))
    && (x.date !== date || !x.time || isDue(x) || minutes(x.time) + x.duration > clock))
    .sort((a, b) => a.date.localeCompare(b.date) || Number(!!isDue(b)) - Number(!!isDue(a)) || (isDue(a) ? (deadlineTime(a) || '24:00').localeCompare(deadlineTime(b) || '24:00') : 0) || byTime(a, b));
}

/** Used by the chat header, scheduled chat messages and optional Mac notifications. */
export function reminder(items: Item[], date = today(), clock = nowMinutes()) {
  const week = weekAhead(items, date, clock);
  const first = week[0];
  if (!first) return undefined;
  const due = week.filter(x => x.date === date && isDue(x));
  const more = due.length > 1 ? ' 오늘 마감은 모두 ' + due.length + '건이에요.' : '';
  const dueTime = deadlineTime(first) ? ' ' + koreanTime(deadlineTime(first)).replace(':00', '시').replace(/:(\d\d)/, '시 $1분') : '';
  const day = first.date === date ? '오늘' : first.date === addDays(date, 1) ? '내일' : weekdayName(first.date) + '요일';
  const text = due.length
    ? '‘' + briefName(first) + '’ 마감은 오늘' + dueTime + (dueTime.endsWith('시') ? '예요.' : '이에요.') + more
    : day + ' ' + when(first) + '‘' + briefName(first) + '’' + (isDue(first) ? ' 마감이에요.' : ' 일정이 있어요.');
  return {text, first, week, due};
}

export function weekText(items: Item[], date = today(), clock = nowMinutes(), deadlinesOnly = false) {
  const list = weekAhead(items, date, clock).filter(x => !deadlinesOnly || isDue(x));
  const label = deadlinesOnly ? '마감할 일' : '주요 일정';
  if (!list.length) return '이번 주에 남은 ' + label + '이 없어요.';
  if (list.length === 1 && isDue(list[0])) {
    const x = list[0];
    const day = x.date === date ? '오늘' : x.date === addDays(date, 1) ? '내일' : weekdayName(x.date) + '요일';
    const by = deadlineTime(x) ? ' ' + koreanTime(deadlineTime(x)).replace(':00', '시').replace(/:(\d\d)/, '시 $1분') : '';
    return '이번 주에는 ‘' + name(x) + '’ 한 건이 남았어요. 마감은 ' + day + by + (by.endsWith('시') ? '예요.' : '이에요.');
  }
  return ['이번 주에 남은 ' + label + '은 ' + list.length + '건이에요.',
    ...list.slice(0, 16).map(x => [x.date === date ? '오늘' : shortDate(x.date) + '(' + weekdayName(x.date) + ')',
      when(x).trim(), isDue(x) ? '[마감]' : '', name(x)].filter(Boolean).join(' ')),
    ...(list.length > 16 ? ['외 ' + (list.length - 16) + '건'] : [])].join('\n');
}
