import React, {useState} from 'react';
import {clock, isDue, type Item} from '../domain';
import {isDailyPlan} from '../daily';
import type {PendingRow} from '../pendingReview';
import {Icon} from './Icon';
import {RoutineIcon} from './RoutineIcon';

export type ReviewProps = {
  rows: PendingRow[];
  onDone: (item: Item) => void;
  onEdit: (item: Item) => void;
  onDismiss: (row: PendingRow) => void;
};

export function PendingReview({rows, onDone, onEdit, onDismiss, compact = false}: ReviewProps & {compact?: boolean}) {
  const [expanded, setExpanded] = useState(false);
  if (!rows.length) return null;
  return <section className="pending-review" aria-label="예정 시간이 지난 일정">
    {!compact && <h3><Icon name="clock" size={14} />완료 확인 <span>{rows.length}건</span></h3>}
    <ul>{(expanded ? rows : rows.slice(0, 2)).map(row => {
      const {item, key, end} = row;
      const skip = isDailyPlan(item);
      const label = skip ? '오늘만 건너뛰기' : '알림 숨기기';
      return <li key={key}>
        <div className="pending-name">
          <strong title={item.title}><RoutineIcon item={item} />{item.title}</strong>
          <time>{clock(end)} {isDue(item) ? '마감' : '종료'}</time>
        </div>
        <div className="pending-actions">
          <button type="button" aria-label={item.title + ' 완료로 표시'} onClick={() => onDone(item)}><Icon name="check" size={13} />완료</button>
          <button type="button" aria-label={item.title + ' 시간 수정'} onClick={() => onEdit(item)}>시간 수정</button>
          <button type="button" aria-label={item.title + ' ' + label} onClick={() => onDismiss(row)}
            title={skip ? '오늘 일정에서만 빼고 완료 기록은 남기지 않아요.' : '일정은 그대로 두고 이 알림만 숨겨요.'}>{label}</button>
        </div>
      </li>;
    })}</ul>
    {rows.length > 2 && <button type="button" className="pending-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? '접기' : '나머지 ' + (rows.length - 2) + '건 보기'}
    </button>}
  </section>;
}
