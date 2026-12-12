import React from 'react';
import {addDays, longDate, today, type Item, type CategoryColors} from '../domain';
import {isDaily, routineIcon} from '../daily';
import {toneStyle} from './cards';
import {Icon} from './Icon';
import {PendingReview,type ReviewProps} from './PendingReview';
import type {Drag} from '../useDrag';

export function ChatPlanner({date,onDate,items,palette,drag,review,onOpen,onToggle,onCreate,onPlan,onCalendar,hidden,children}:{
  review:ReviewProps;date:string;onDate:(d:string)=>void;items:Item[];palette:CategoryColors;drag:Drag;onOpen:(x:Item)=>void;
  onToggle:(x:Item)=>void;onCreate:()=>void;onPlan:()=>void;onCalendar:()=>void;hidden?:boolean;children:React.ReactNode;
}) {
  const tasks=items.filter(x=>x.date===date&&!x.time&&x.kind!=='note'&&!x.routine&&!isDaily(x)&&!routineIcon(x));
  const open=tasks.filter(x=>!x.done),done=tasks.filter(x=>x.done);
  const rows=(list:Item[])=>list.map(x=><li key={x.id} data-item-id={x.id} style={toneStyle(x,palette)} className={x.done?'is-done':''}>
    <input type="checkbox" checked={x.done} aria-label={x.title+' 완료'} onChange={()=>onToggle(x)}/>
    <button type="button" onPointerDown={e=>drag.begin(e,x,'move','panel')} onClick={()=>onOpen(x)}>{x.title}</button>
    {x.deadline&&<small>마감</small>}
  </li>);
  return <section className="chat-plan" aria-label="함께 보는 시간표" hidden={hidden}>
    <header className="chat-plan-head">
      <div className="chat-plan-date"><button className="icon-button" type="button" aria-label="전날 시간표" onClick={()=>onDate(addDays(date,-1))}><Icon name="left" size={15}/></button>
        <strong>{longDate(date)}</strong>
        <button className="icon-button" type="button" aria-label="다음 날 시간표" onClick={()=>onDate(addDays(date,1))}><Icon name="right" size={15}/></button>
        {date!==today()&&<button className="ghost small" type="button" onClick={()=>onDate(today())}>오늘</button>}
      </div>
      <div className="row"><button type="button" className="primary small" onClick={onPlan}>오늘 계획</button>
        <button type="button" className="icon-button" aria-label="일정표에서 크게 보기" title="일정표에서 크게 보기" onClick={onCalendar}><Icon name="calendar" size={17}/></button></div>
    </header>
    <div className="chat-plan-timeline">{children}</div>
    <section className="chat-task-tray" data-task-drop="" data-returning={drag.view?.returning||undefined} aria-label="시간 미정 할 일">
      <header><h2>시간 미정 <span>{open.length}</span></h2><button type="button" className="ghost small" onClick={onCreate}>할 일 추가</button></header>
      {drag.view?.returning?<p className="chat-drop-hint">여기에 놓으면 시간 미정으로 옮겨요</p>:<p>시간표로 끌어 놓거나 플롭에게 배치를 맡겨 보세요.</p>}
      <ul>{rows(open)}</ul>
      {!!review.rows.length&&<details className="chat-review"><summary>마치셨나요? {review.rows.length}건</summary><PendingReview {...review} /></details>}
      {!open.length&&<p className="chat-tray-empty">시간을 정하지 않은 할 일이 없어요.</p>}
      {!!done.length&&<details><summary>완료한 일 {done.length}개</summary><ul>{rows(done)}</ul></details>}
    </section>
  </section>;
}
