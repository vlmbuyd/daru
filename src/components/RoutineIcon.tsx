import React from 'react';
import {routineIcon} from '../daily';
import type {Item} from '../domain';
import {CategoryIcon} from './CategoryIcon';

const paths = {
  sleep: 'M20.5 14.4A9 9 0 0 1 9.6 3.5a8.8 8.8 0 1 0 10.9 10.9Z',
  meal: 'M4.5 3.5v5a3 3 0 0 0 6 0v-5 M7.5 3.5v17 M19 20.5v-17c-2.5 1.6-4 4.5-4 9.5h4',
};

export function RoutineIcon({item}: {item: Item}) {
  const icon = routineIcon(item);
  if (!icon) return <CategoryIcon item={item} />;
  return (
    <svg className={`routine-icon routine-icon-${icon}`} aria-hidden="true" focusable="false"
      width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
      style={{display: 'inline-block', verticalAlign: '-0.13em', marginInlineEnd: '0.28em', flexShrink: 0, pointerEvents: 'none'}}>
      <path d={paths[icon]} />
    </svg>
  );
}
