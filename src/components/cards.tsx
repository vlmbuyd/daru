import React from 'react';
import {routineIcon} from '../daily';
import {isDue, addDays, categoryLabel, categoryName, colorOf, shortDate, today, toneDark, type CategoryColors, type CategoryLabels, type Item} from '../domain';

/** Sleep and meals take the theme's quiet routine colors unless the item has its own color. */
const routineTone = {'--c-bg': 'var(--routine-bg)', '--c-fg': 'var(--routine-fg)', '--c-bd': 'var(--routine-bd)'} as React.CSSProperties;

export function toneStyle(item: Item, palette: CategoryColors) {
  if (!item.color && routineIcon(item)) return routineTone;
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
export function CategoryTag({item, labels}: {item: Item; labels: CategoryLabels}) {
  if (!item.category) return null;
  return <span className="sr-only">, {categoryLabel(categoryName(item.category), labels)}</span>;
}

export function PriorityFlag({item}: {item: Item}) {
  return item.priority === '높음' ? <span className="flag flag-high" role="img" aria-label="중요" title="중요한 일"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor"/><path d="M8 4.5v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/><circle cx="8" cy="11" r=".8" fill="currentColor"/></svg></span> : null;
}

/** Importance and deadline are shown apart from the category color. */
export function Flags({item}: {item: Item}) {
  return <>
    <PriorityFlag item={item} />
    {isDue(item) && <span className="flag flag-due">마감</span>}
  </>;
}
