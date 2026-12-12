import {PlopRipple, usePlopRipple} from './PlopRipple';
import React, {useEffect, useRef, useState} from 'react';
import {addDays, longDate, today, type Item, type CategoryColors} from '../domain';
import {isDaily, routineIcon} from '../daily';
import {isDue} from '../reminders';
import {useImeEnter} from '../useImeEnter';
import {toneStyle} from './cards';
import {Icon} from './Icon';
import {PendingReview,type ReviewProps} from './PendingReview';
import type {Drag} from '../useDrag';

/** A fixed event/deadline must never be redated by planning today's work. */
export const canPlanItem = (x: Item, date: string) => !x.done && !x.google?.readOnly && !x.routine && !isDaily(x) && !routineIcon(x)
  && !isDue(x) && (x.kind==='task'||x.kind==='note') && (!x.date || x.date<=date);
export function ChatPlanner({date,onDate,view,onView,focusSignal,items,palette,drag,review,onOpen,onToggle,onCapture,onBring,onAsk,onCalendar,hidden,children}:{
  review:ReviewProps;date:string;onDate:(d:string)=>void;view:'day'|'week';onView:(v:'day'|'week')=>void;focusSignal:number;
  items:Item[];palette:CategoryColors;drag:Drag;onOpen:(x:Item)=>void;onToggle:(x:Item)=>void;
  onCapture:(text:string)=>Promise<string>;onBring:(x:Item)=>Promise<boolean>;onAsk:()=>void;onCalendar:()=>void;hidden?:boolean;children:React.ReactNode;
}) {
  const [draft,setDraft]=useState(''),[query,setQuery]=useState(''),[hint,setHint]=useState(''),[working,setWorking]=useState(false);
  const saving=useRef(false),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(focusSignal&&!hidden)input.current?.focus({preventScroll:true});},[focusSignal,hidden]);
  const tasks=items.filter(x=>x.date===date&&!x.time&&x.kind!=='note'&&!x.routine&&!isDaily(x)&&!routineIcon(x));
  const open=tasks.filter(x=>!x.done),done=tasks.filter(x=>x.done);
  const pool=items.filter(x=>canPlanItem(x,date)&&(x.date!==date||x.kind==='note')&&x.title.toLowerCase().includes(query.toLowerCase()));
  const ripple=usePlopRipple();
  async function capture(){
    if(!draft.trim()||saving.current)return;
    saving.current=true;setWorking(true);
    try{const error=await onCapture(draft);setHint(error||'담았어요. 시간표로 끌어 놓으면 시간이 정해져요.');if(!error){setDraft('');ripple.play();}}
    finally{saving.current=false;setWorking(false);}
  }
  const ime=useImeEnter(()=>void capture());
  const rows=(list:Item[])=>list.map(x=><li key={x.id} data-item-id={x.id} style={toneStyle(x,palette)} className={x.done?'is-done':''}>
    <input type="checkbox" checked={x.done} aria-label={x.title+' 완료'} onChange={()=>onToggle(x)}/>
    <button type="button" onPointerDown={e=>drag.begin(e,x,'move','panel')} onClick={()=>onOpen(x)}>{x.title}</button>
    {isDue(x)&&<small>마감</small>}
  </li>);
  const disclosure=(title:string,count:number)=><><Icon name="right" size={13}/><span>{title}</span><small>{count}</small></>;
  return <section className={'chat-plan is-'+view} aria-label="함께 보는 시간표" hidden={hidden}>
    <header className="chat-plan-head">
      <div className="chat-plan-date"><button className="icon-button" type="button" aria-label={view==='week'?'이전 주 시간표':'전날 시간표'} onClick={()=>onDate(addDays(date,view==='week'?-7:-1))}><Icon name="left" size={15}/></button>
        <strong>{longDate(date)}</strong>
        <button className="icon-button" type="button" aria-label={view==='week'?'다음 주 시간표':'다음 날 시간표'} onClick={()=>onDate(addDays(date,view==='week'?7:1))}><Icon name="right" size={15}/></button>
        {date!==today()&&<button className="ghost small" type="button" onClick={()=>onDate(today())}>오늘</button>}
      </div>
      <div className="chat-plan-tools"><div className="chat-plan-views" role="group" aria-label="계획 시간표 보기">{(['day','week'] as const).map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>onView(v)}>{v==='day'?'하루':'주간'}</button>)}</div>
        <button type="button" className="icon-button" aria-label="시간표에서 크게 보기" title="시간표에서 크게 보기" onClick={onCalendar}><Icon name="calendar" size={17}/></button></div>
    </header>
    <div className="chat-plan-body">
      <section className="chat-task-tray" data-task-drop="" data-returning={drag.view?.returning||undefined} aria-label="시간 미정 할 일">
        <header><h2>{date===today()?'오늘 할 일':'이날 할 일'}</h2><span className="chat-task-count">{open.length}</span></header>
        <form className="chat-plan-capture plop-drop" onSubmit={e=>{e.preventDefault();void capture();}}>
          <PlopRipple signal={ripple.signal}/><input ref={input} aria-label="할 일 담기" placeholder="할 일을 툭 던져두세요" value={draft} disabled={working} onChange={e=>setDraft(e.target.value)} {...ime}/>
          <button type="submit" className="icon-button" aria-label="계획에 담기" disabled={!draft.trim()||working}><Icon name="plus" size={16}/></button>
        </form>
        <div className="chat-plan-list">
          <p className="chat-drop-hint" role="status">{drag.view?.returning?'놓으면 시간 미정으로 바뀌어요':hint||'시간표로 끌어 놓아 배치해 보세요.'}</p>
          <ul>{rows(open)}</ul>
          {!open.length&&<p className="chat-tray-empty">생각나는 일을 던져 두세요.</p>}
          <details className="plan-disclosure"><summary>{disclosure('미뤄 둔 일과 메모',pool.length)}</summary>
            <input type="search" aria-label="미뤄 둔 일 검색" placeholder="제목으로 찾기" value={query} onChange={e=>setQuery(e.target.value)}/>
            <ul className="chat-plan-pool">{pool.map(x=><li key={x.id}><div><span>{x.title}</span><small>{x.date||'날짜 미정'}</small></div>
              <button type="button" className="icon-button" aria-label={x.title+' 이날 할 일에 추가'} disabled={working} onClick={async()=>{if(saving.current)return;saving.current=true;setWorking(true);try{if(!await onBring(x))setHint('일정이 변경됐어요. 다시 확인해 주세요.');}finally{saving.current=false;setWorking(false);}}}><Icon name="plus" size={16}/></button></li>)}</ul>
            {!pool.length&&<p>가져올 일이 없어요.</p>}
          </details>
          {!!review.rows.length&&<details className="plan-disclosure chat-review"><summary>{disclosure('마치셨나요?',review.rows.length)}</summary><PendingReview {...review}/></details>}
          {!!done.length&&<details className="plan-disclosure"><summary>{disclosure('완료한 일',done.length)}</summary><ul>{rows(done)}</ul></details>}
        </div>
        <button type="button" className="chat-plan-ask" onClick={onAsk}><Icon name="spark" size={16}/>비서와 계획 정리하기</button>
      </section>
      <div className="chat-plan-timeline">{children}</div>
    </div>
  </section>;
}
