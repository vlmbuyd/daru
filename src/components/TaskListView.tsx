import React, {useId, useRef, useState} from 'react';
import {addDays, categoryKey, categoryLabel, mondayOf, shortDate, today, weekdayName, type Item, type CategoryColors, type CategoryLabels} from '../domain';
import {isDaily, routineIcon} from '../daily';
import {useImeEnter} from '../useImeEnter';
import {Flags, toneStyle} from './cards';
import {Icon} from './Icon';
import {Accordion} from './Accordion';
import {PlopRipple, usePlopRipple} from './PlopRipple';
import {canArrange, compareListItems, type ListDrop} from '../listOrder';
import type {Drag} from '../useDrag';

export type ListScope = 'day' | 'week';
const scopes = [{key:'day', label:'이날 할 일'}, {key:'week', label:'주간 보드'}] as const;
export function listRecords(items: Item[], date: string, scope: ListScope) {
  return items.filter(x => scope === 'day' ? x.date === date : x.date >= mondayOf(date) && x.date <= addDays(mondayOf(date),6))
    .sort((a,b) => a.date.localeCompare(b.date) || compareListItems(a,b));
}
const routine = (x: Item) => !!(x.routine || isDaily(x) || routineIcon(x));

type Props = {
  ready?: boolean;
  date: string; items: Item[]; palette: CategoryColors; labels: CategoryLabels;
  drag?: Drag;
  onMove?: (item: Item, target: ListDrop) => void;
  onDate: (date: string) => void; onOpen: (item: Item) => void; onToggle: (item: Item) => void;
  onCapture: (text: string, date: string) => Promise<string>;
};
export function TaskListView({date,items,palette,labels,ready=true,drag,onMove,onDate,onOpen,onToggle,onCapture}: Props) {
  const [scope,setScope] = useState<ListScope>('day');
  const tabsId = useId(), content = useRef<HTMLDivElement>(null);
  const [text,setText] = useState(''), [message,setMessage] = useState('');
  const [working,setWorking] = useState(false);
  const saving = useRef(false), input = useRef<HTMLInputElement>(null);
  const ripple = usePlopRipple();
  const week = Array.from({length:7},(_,i)=>addDays(mondayOf(date),i));
  function selectScope(next: ListScope) {
    if (next === scope) return;
    setScope(next);setMessage('');
    if (content.current) content.current.scrollTop = 0;
  }
  async function capture() {
    if (!ready || !text.trim() || saving.current) return;
    const raw = text; saving.current=true;setWorking(true);
    try {
      const error = await onCapture(raw,date);
      setMessage(error || '퐁당, 담았어요.');
      if (!error) { setText(current => current === raw ? '' : current); ripple.play(); }
    } catch { setMessage('저장하지 못했어요. 다시 시도해 주세요.'); }
    finally { saving.current=false;setWorking(false);input.current?.focus({preventScroll:true}); }
  }
  const ime = useImeEnter(()=>void capture());
  function keyboardMove(e: React.KeyboardEvent, item: Item) {
    if (!ready || !onMove || !canArrange(item) || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();e.stopPropagation();
    if (e.key==='ArrowLeft'||e.key==='ArrowRight') {onMove(item,{date:addDays(item.date,e.key==='ArrowLeft'?-1:1)});return;}
    const peers=listRecords(items,item.date,'day').filter(x=>x.done===item.done&&canArrange(x));
    const index=peers.findIndex(x=>x.id===item.id);
    if(e.key==='ArrowUp'&&index>0)onMove(item,{date:item.date,beforeId:peers[index-1].id});
    if(e.key==='ArrowDown'&&index<peers.length-1)onMove(item,{date:item.date,beforeId:peers[index+2]?.id});
  }
  const row = (x:Item) => <li className={'list-task'+(x.done?' is-done':'')+(drag?.view?.id===x.id?' is-drag-source':'')} key={x.id}
    data-item-id={x.id} data-list-item={x.id} data-done={x.done} style={toneStyle(x,palette)}
    onPointerDown={e=>{if(ready&&canArrange(x)&&!(e.target as HTMLElement).closest('input,.list-task-edit'))drag?.begin(e,x,'move','list');}}>
    <input type="checkbox" checked={x.done} disabled={!ready||x.google?.readOnly} aria-label={x.title+' 완료'} onChange={()=>onToggle(x)}/>
    <button type="button" className="list-task-title" onClick={()=>onOpen(x)}><span>{x.title}</span>
      <small><i className="list-category-dot"/>{categoryLabel(categoryKey(x.category,palette),labels)}{x.time&&<span>{x.time}</span>}<Flags item={x}/>{x.google?.readOnly&&' 읽기 전용'}</small>
    </button>
    {canArrange(x)&&<button type="button" className="list-grip" aria-label={x.title+' 이동'} title="끌어서 순서와 날짜 바꾸기 · 방향키로도 이동" disabled={!ready} onKeyDown={e=>keyboardMove(e,x)}><span aria-hidden="true">⠿</span></button>}
    <button type="button" className="icon-button list-task-edit" aria-label={x.title+' 수정'} onClick={()=>onOpen(x)}><Icon name="right" size={14}/></button>
  </li>;
  function dayRows(d: string) {
    const rows=listRecords(items,d,'day'), regular=rows.filter(x=>!routine(x));
    const open=regular.filter(x=>!x.done), done=regular.filter(x=>x.done), daily=rows.filter(routine);
    return <>
      <h3 className="list-section-label">할 일 <small>{open.length}</small></h3>
      <ul className="list-open-tasks">{open.map(row)}</ul>
      {!open.length&&<p className="list-empty">{done.length?'할 일을 마쳤어요':'일을 던지거나 여기로 끌어 놓으세요.'}</p>}
      {!!done.length&&<Accordion title="완료한 일" count={done.length}><ul>{done.map(row)}</ul></Accordion>}
      {!!daily.length&&<Accordion title="매일 하는 일" count={daily.length}><ul>{daily.map(row)}</ul></Accordion>}
    </>;
  }
  return <section className={'task-page'+(scope==='week'?' is-week-board':'')} aria-label="할 일 목록">
    <div className="list-topbar"><nav className="list-tabs" role="tablist" aria-label="목록 보기" aria-orientation="horizontal" onKeyDown={e=>{
      const index=scopes.findIndex(x=>x.key===scope);
      const next=e.key==='ArrowRight'?(index+1)%scopes.length:e.key==='ArrowLeft'?(index+scopes.length-1)%scopes.length:e.key==='Home'?0:e.key==='End'?scopes.length-1:-1;
      if(next<0)return;
      e.preventDefault();selectScope(scopes[next].key);
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({preventScroll:true});
    }}>
      {scopes.map(({key,label})=><button type="button" role="tab" key={key} id={`${tabsId}-${key}`} aria-controls={`${tabsId}-panel`} aria-selected={scope===key} tabIndex={scope===key?0:-1} onClick={()=>selectScope(key)}>{label}</button>)}
    </nav></div>
    <div ref={content} className="task-list-scroll" data-list-scroll="" role="tabpanel" tabIndex={0} id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${scope}`}>
      <div className="task-page-inner">
        {scope==='day'?<nav className="list-week" aria-label="목록 날짜 선택">{week.map(d=><button type="button" key={d} data-list-date={d} aria-pressed={d===date} aria-label={d+' 할 일'} className={d===today()?'is-today':''} onClick={()=>onDate(d)}>
          <span>{weekdayName(d)}</span><strong>{Number(d.slice(-2))}</strong><i aria-hidden="true" className={items.some(x=>x.date===d&&!x.done)?'has-items':''}/>
        </button>)}</nav>:<div className="board-week-nav"><button type="button" className="icon-button" aria-label="보드 이전 주" onClick={()=>onDate(addDays(date,-7))}><Icon name="left" size={16}/></button><span>{shortDate(week[0])} – {shortDate(week[6])}</span><button type="button" className="icon-button" aria-label="보드 다음 주" onClick={()=>onDate(addDays(date,7))}><Icon name="right" size={16}/></button><small>{shortDate(date)}에 담아요</small></div>}
        <form className="list-capture plop-drop" onSubmit={e=>{e.preventDefault();void capture();}}>
          <PlopRipple signal={ripple.signal}/><span className="plop-drop-dot" aria-hidden="true"/>
          <input ref={input} aria-label="목록에 할 일 던지기" placeholder="할 일을 툭, Enter로 담아요" value={text} onChange={e=>setText(e.target.value)} {...ime}/>
          <button type="submit" className="icon-button" aria-label="목록에 담기" disabled={!ready||!text.trim()||working}><Icon name="send" size={17}/></button>
        </form>
        <div className="list-feedback" role="status">{message}</div>
        {scope==='week'?<div className="week-board" aria-label="이번 주 할 일 보드">{week.map(d=><section className={'week-card'+(d===today()?' is-today':'')+(d===date?' is-selected':'')} data-list-date={d} key={d} aria-label={d+' 보드'}>
          <header><button type="button" className="week-card-date" aria-pressed={d===date} onClick={()=>onDate(d)}><span>{weekdayName(d)}</span><strong>{Number(d.slice(-2))}</strong>{d===today()&&<small>오늘</small>}</button><button type="button" className="icon-button" aria-label={d+'에 할 일 담기'} onClick={()=>{onDate(d);input.current?.focus();}}>+</button></header>
          {dayRows(d)}
        </section>)}</div>:<div className="list-day-content" data-list-date={date}>{dayRows(date)}</div>}
      </div>
    </div>
  </section>;
}
