import React from 'react';
import {isBirthday} from '../birthdays';
import {isDue, addDays, categoryLabel, categoryName, colorOf, shortDate, today, toneDark, type CategoryColors, type CategoryLabels, type Item} from '../domain';

export function toneStyle(item: Item, palette: CategoryColors) {
  const appointment = isBirthday(item) || item.category === '개인 약속' || item.category === '회의';
  const quiet = !item.color && !appointment && (item.routine || categoryName(item.category) === '생활·식사');
  const t = toneDark(colorOf(item, palette), quiet);
  return {'--c-bg': t.bg, '--c-fg': t.text, '--c-bd': t.border} as React.CSSProperties;
}

export const kindLabel = {task: '할 일', event: '일정', note: '메모'} as const;

export function dateLabel(date: string) {
  if (!date) return '날짜 없음';
  const t = today();
  if (date === t) return '오늘';
  if (date === addDays(t, 1)) return '내일';
  if (date === addDays(t, -1)) return '어제';
  return date.slice(0, 4) === t.slice(0, 4) ? shortDate(date) : `${date.slice(0, 4)}년 ${shortDate(date)}`;
}

/** On screen the category is shown by color only; screen readers still hear its name. */
export function CategoryTag({item, labels}: {item: Item; labels: CategoryLabels}) {
  if (!item.category) return null;
  return <span className="sr-only">, {categoryLabel(categoryName(item.category), labels)}</span>;
}

/** Importance and deadline are shown apart from the category color. */
export function Flags({item}: {item: Item}) {
  return <>
    {item.priority === '높음' && <span className="flag flag-high">중요</span>}
    {isDue(item) && <span className="flag flag-due">마감</span>}
  </>;
}
