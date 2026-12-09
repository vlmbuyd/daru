import React from 'react';
import {addDays, categoryName, colorOf, shortDate, today, toneDark, type CategoryColors, type Item} from '../domain';

export function toneStyle(item: Item, palette: CategoryColors) {
  const t = toneDark(colorOf(item, palette));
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
export function CategoryTag({item}: {item: Item}) {
  if (!item.category) return null;
  return <span className="sr-only">, {categoryName(item.category)}</span>;
}

/** Importance and deadline are shown apart from the category color. */
export function Flags({item}: {item: Item}) {
  return <>
    {item.priority === '높음' && <span className="flag flag-high">중요</span>}
    {item.deadline && <span className="flag flag-due">마감</span>}
  </>;
}
