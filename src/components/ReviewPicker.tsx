import React, {useState} from 'react';
import {addDays, mondayOf, monthDates, shortDate} from '../domain';
import type {Scope} from '../insights';
import {Icon} from './Icon';

export function choices(scope: Scope, cursor: string) {
  const year = Number(cursor.slice(0,4)), month = cursor.slice(0,7);
  const days = monthDates(month).filter(d => d.startsWith(month));
  if (scope === 'year') return Array.from({length: 10}, (_,i) => String(year - year % 10 + i) + '-01-01');
  if (scope === 'month') return Array.from({length: 12}, (_,i) => year + '-' + String(i+1).padStart(2,'0') + '-01');
  if (scope === 'week') return days.filter((d,i) => !i || mondayOf(d) === d);
  return days;
}

function spanLabel(scope:Scope, date:string) {
  const y = date.slice(0,4) + '년';
  if (scope === 'year') return y;
  if (scope === 'month') return y + ' ' + Number(date.slice(5,7)) + '월';
  if (scope === 'day') return y + ' ' + shortDate(date);
  const start = mondayOf(date), end = addDays(start,6);
  return start.slice(0,4) + '년 ' + shortDate(start) + ' – ' + (start.slice(0,4) !== end.slice(0,4) ? end.slice(0,4) + '년 ' : '') + shortDate(end);
}

type Props = {scope: Scope; anchor: string; now: string; go: (date:string) => void};

/** Pick one period to look back on. The comparison with the period before sits in the review itself. */
export function ReviewPicker({scope, anchor, now, go}: Props) {
  const [cursor, browse] = useState(anchor);
  const dates = choices(scope, cursor);
  const key = (d:string) => scope === 'week' ? mondayOf(d) : d.slice(0, scope === 'year' ? 4 : scope === 'month' ? 7 : 10);
  const month = scope === 'week' || scope === 'day';
  const label = scope === 'year' ? dates[0].slice(0,4) + ' – ' + dates[9].slice(0,4)
    : cursor.slice(0,4) + '년' + (month ? ' ' + Number(cursor.slice(5,7)) + '월' : '');
  const shift = (n:number) => month ? addDays(n < 0 ? dates[0] : dates.at(-1)!,n)
    : String(Number(dates[0].slice(0,4)) + (scope === 'year' ? 10 : 1)*n) + '-01-01';
  return <section className="period-picker" aria-label="기간 선택">
    <div className="period-nav">
      <button type="button" className="icon-button" aria-label="이전 목록" disabled={Number(dates[0].slice(0,4)) <= 1000} onClick={() => browse(shift(-1))}><Icon name="left" size={14}/></button>
      <strong>{label}</strong>
      <button type="button" className="icon-button" aria-label="다음 목록" disabled={shift(1)>now} onClick={() => browse(shift(1))}><Icon name="right" size={14}/></button>
    </div>
    <div className={'period-options is-' + scope}>
      {dates.map((date,i) => {
        const selected = key(anchor) === key(date);
        const start = mondayOf(date);
        return <button key={date} type="button" aria-pressed={selected} title={spanLabel(scope,date)}
          disabled={date>now} onClick={() => go(date)}>
          {scope === 'week' ? <>{i+1}주 <small>{shortDate(start)} – {shortDate(addDays(start,6))}</small></>
            : scope === 'month' ? (i+1)+'월' : scope === 'year' ? date.slice(0,4)+'년' : i+1}
        </button>;
      })}
    </div>
  </section>;
}
