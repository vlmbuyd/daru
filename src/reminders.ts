import {deadlineTime, isDue, addDays, inMonthView, koreanTime, minutes, mondayOf, nowMinutes, shortDate, today, weekdayName, type Item} from './domain';
import {routineIcon} from './daily';
import {birthdaysNear, isBirthday} from './birthdays';
import {byTime} from './rules';

export {isDue};
/** A recurring lunch with someone is still an appointment, even when routines are hidden. */
export function quietRoutine(item: Item) {
  if (isDue(item) || item.priority === '높음' || item.category === '개인 약속' || item.category === '회의') return false;
  if (routineIcon(item)) return true;
  return !!item.routine && !inMonthView(item) && !/외식|식당|모임|스터디|회의|약속|회식|식사|브런치|(?:와|과|랑|함께|같이)\s*(?:아침|점심|저녁|밥)/.test(item.title);
}

// A time slot by itself doesn't turn a personal plan into a reminder.
export function commitment(x: Item) {
  if (x.kind === 'note' || quietRoutine(x)) return false;
  if (isDue(x) || isBirthday(x) || x.priority === '높음') return true;
  if (x.category === '개인 약속' || x.category === '회의') return true;
  const title = x.title.replace(/\s/g, '');
  if (/이어보기|혼자|(?:회의|스터디|발표|면접|세미나|워크숍|모임|시험|수업|인터뷰)(?:준비|연습|자료정리)/.test(title)) return false;
  return /약속|면접|미팅|회의|스터디|모임|회식|예약|검진|병원|치과|진료|행사|세미나|워크숍|시험|수업|상담|결혼식|커피챗|인터뷰|출국|항공|기차|(?:와|과|랑|함께|같이)(?:아침|저녁|점심|식사|밥|영화|브런치)/.test(title)
    || !!x.google || x.monthly === true;
}

const name = (x: Item) => x.title.replace(/\s+/g, ' ').trim();
const briefName = name;
const when = (x: Item) => deadlineTime(x) ? koreanTime(deadlineTime(x)) + ' ' : '';

/** Only the current week's outstanding commitments. A timed meeting ends, an unfinished deadline stays due. */
export function weekAhead(items: Item[], date = today(), clock = nowMinutes()) {
  const end = addDays(mondayOf(date), 6);
  return birthdaysNear(items, date).filter(x => !x.done && x.kind !== 'note' && x.date >= date && x.date <= end
    && (isDue(x) || (x.monthly !== false && commitment(x)))
    && (x.date !== date || !x.time || isDue(x) || minutes(x.time) > clock))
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
