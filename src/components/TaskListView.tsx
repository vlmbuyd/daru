import React, {useId, useRef, useState} from 'react';
import {addDays, categoryKey, categoryLabel, mondayOf, shortDate, today, weekdayName, type Item, type CategoryColors, type CategoryLabels} from '../domain';
import {isDaily, routineIcon} from '../daily';
import {useImeEnter} from '../useImeEnter';
import {Flags, dateLabel, toneStyle} from './cards';
import {Icon} from './Icon';
import {PlopRipple, usePlopRipple} from './PlopRipple';

export type ListScope = 'day' | 'week' | 'upcoming' | 'inbox';
const scopes = [
  {key:'day', label:'이날 할 일'},
  {key:'week', label:'주간 보드'},
  {key:'upcoming', label:'다가오는 7일'},
  {key:'inbox', label:'모아 둔 일'},
] as const;
export function listRecords(items: Item[], date: string, scope: ListScope, now = today()) {
  return items.filter(x => scope === 'day' ? x.date === date
    : scope === 'week' ? x.date >= mondayOf(date) && x.date <= addDays(mondayOf(date),6)
    : scope === 'upcoming' ? !!x.date && x.date > date && x.date <= addDays(date, 7)
    : !x.done && (x.kind === 'note' || !x.date || (x.date < now && x.kind === 'task' && !x.routine && !isDaily(x) && !routineIcon(x))))
    .sort((a, b) => a.date.localeCompare(b.date) || Number(b.priority === '높음') - Number(a.priority === '높음') || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title));
}

type Props = {
  ready?: boolean;
  date: string; items: Item[]; palette: CategoryColors; labels: CategoryLabels;
  onDate: (date: string) => void; onOpen: (item: Item) => void; onToggle: (item: Item) => void;
  onCapture: (text: string, date: string) => Promise<string>;
  onAsk: (request: string) => void;
};
export function TaskListView({date,items,palette,labels,ready=true,onDate,onOpen,onToggle,onCapture,onAsk}: Props) {
  const [scope,setScope] = useState<ListScope>('day');
  const tabsId = useId();
  const content = useRef<HTMLDivElement>(null);
  function selectScope(next: ListScope) {
    if (next === scope) return;
    setScope(next);setMessage('');
    if (content.current) content.current.scrollTop = 0;
  }
  const [text,setText] = useState(''), [message,setMessage] = useState('');
  const [working,setWorking] = useState(false);
  const saving = useRef(false), input = useRef<HTMLInputElement>(null);
  const ripple = usePlopRipple();
  const rows = listRecords(items,date,scope);
  const routines = rows.filter(x => x.routine || isDaily(x) || routineIcon(x));
  const regular = rows.filter(x => !routines.includes(x));
  const done = regular.filter(x => x.done), open = regular.filter(x => !x.done);
  const groups = new Map<string,Item[]>();
  for (const x of open) { const key = scope === 'day' ? categoryKey(x.category,palette) : x.date; groups.set(key,[...(groups.get(key)??[]),x]); }
  const week = Array.from({length:7},(_,i)=>addDays(mondayOf(date),i));
  async function capture() {
    if (!ready || !text.trim() || saving.current) return;
    const raw = text; saving.current=true;setWorking(true);
    try {
      const error = await onCapture(raw,scope==='inbox'?'':date);
      setMessage(error || '퐁당, 담았어요.');
      if (!error) { setText(current => current === raw ? '' : current); if (scope === 'upcoming') setScope('day'); ripple.play(); }
    } catch { setMessage('저장하지 못했어요. 다시 시도해 주세요.'); }
    finally { saving.current=false;setWorking(false);input.current?.focus({preventScroll:true}); }
  }
  const ime = useImeEnter(()=>void capture());
  const row = (x:Item) => <li className={'list-task'+(x.done?' is-done':'')} key={x.id} data-item-id={x.id} style={toneStyle(x,palette)}>
    <input type="checkbox" checked={x.done} disabled={x.google?.readOnly} aria-label={x.title+' 완료'} onChange={()=>onToggle(x)}/>
    <button type="button" className="list-task-title" onClick={()=>onOpen(x)}><span>{x.title}</span>
      <small>{x.time || (x.kind==='note'?'메모':'')}{scope==='inbox'&&x.date?' '+dateLabel(x.date):''}<Flags item={x}/>{x.google?.readOnly&&' 읽기 전용'}</small>
    </button>
    <button type="button" className="icon-button list-task-edit" aria-label={x.title+' 수정'} onClick={()=>onOpen(x)}><Icon name="right" size={14}/></button>
  </li>;
  return <section className={'task-page'+(scope==='week'?' is-week-board':'')} aria-label="할 일 목록">
    <nav className="list-tabs" role="tablist" aria-label="목록 보기" aria-orientation="horizontal" onKeyDown={e=>{
      const index=scopes.findIndex(x=>x.key===scope);
      const next=e.key==='ArrowRight'?(index+1)%scopes.length:e.key==='ArrowLeft'?(index+scopes.length-1)%scopes.length:e.key==='Home'?0:e.key==='End'?scopes.length-1:-1;
      if(next<0)return;
      e.preventDefault();selectScope(scopes[next].key);
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({preventScroll:true});
    }}>
      {scopes.map(({key,label})=><button type="button" role="tab" key={key} id={`${tabsId}-${key}`} aria-controls={`${tabsId}-panel`} aria-selected={scope===key} tabIndex={scope===key?0:-1} onClick={()=>selectScope(key)}>{label}</button>)}
    </nav>
    <div ref={content} className="task-list-scroll" role="tabpanel" tabIndex={0} id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${scope}`}>
    <div className="task-page-inner">
      {scope!=='week'&&<nav className="list-week" aria-label="목록 날짜 선택">{week.map(d=><button type="button" key={d} aria-pressed={d===date} aria-label={d+' 할 일'} className={(d===today()?'is-today':'')} onClick={()=>onDate(d)}>
        <span>{weekdayName(d)}</span><strong>{Number(d.slice(-2))}</strong><i aria-hidden="true" className={items.some(x=>x.date===d&&!x.done)?'has-items':''}/>
      </button>)}</nav>}
      <div className="list-intro"><div><h2>{scope==='week'?'한 주를 한눈에':scope==='inbox'?'아직 정하지 않아도 괜찮아요':scope==='upcoming'?'다가오는 날을 가볍게':date===today()?'오늘, 하나씩 해볼까요?':shortDate(date)+'의 할 일'}</h2><p>{scope==='week'?'날짜마다 해야 할 일을 펼쳐두고, 하루의 여유를 살펴보세요.':scope==='inbox'?'메모와 미뤄 둔 일을 모았어요. 비서와 함께 정리해 보세요.':'시간을 정하지 않아도 괜찮아요. 생각나는 일부터 던져 두세요.'}</p></div></div>
      <form className="list-capture plop-drop" onSubmit={e=>{e.preventDefault();void capture();}}>
        <PlopRipple signal={ripple.signal}/><span className="plop-drop-dot" aria-hidden="true"/>
        <input ref={input} aria-label="목록에 할 일 던지기" placeholder={scope==='inbox'?'생각나는 일을 툭 던져두세요':'할 일을 툭, Enter로 담아요'} value={text} onChange={e=>setText(e.target.value)} {...ime}/>
        <button type="submit" className="icon-button" aria-label="목록에 담기" disabled={!ready||!text.trim()||working}><Icon name="send" size={17}/></button>
      </form>
      <div className="list-feedback"><span role="status">{message}</span><button type="button" className="link" onClick={()=>onAsk(scope==='inbox'?'미뤄 둔 일과 메모를 살펴보고 할 일을 정리해 줘. 마감과 고정 일정은 유지해 줘.':`${date}부터 ${scope==='upcoming'||scope==='week'?'일주일':'하루'} 동안 할 일을 살펴보고 현실적인 계획을 제안해 줘.`)}><Icon name="spark" size={14}/>비서와 정리하기</button></div>
      {scope==='week' ? <>
        <div className="board-week-nav"><button type="button" className="icon-button" aria-label="보드 이전 주" onClick={()=>onDate(addDays(date,-7))}><Icon name="left" size={16}/></button><span>{shortDate(week[0])} – {shortDate(week[6])}</span><button type="button" className="icon-button" aria-label="보드 다음 주" onClick={()=>onDate(addDays(date,7))}><Icon name="right" size={16}/></button><small>{shortDate(date)}에 담아요</small></div>
        <div className="week-board" aria-label="이번 주 할 일 보드">{week.map(d=>{
          const dayRows=listRecords(items,d,'day'), regular=dayRows.filter(x=>!x.routine&&!isDaily(x)&&!routineIcon(x));
          const open=regular.filter(x=>!x.done), done=regular.filter(x=>x.done), routine=dayRows.filter(x=>!regular.includes(x));
          return <section className={'week-card'+(d===today()?' is-today':'')+(d===date?' is-selected':'')} key={d} aria-label={d+' 보드'}>
            <header><button type="button" className="week-card-date" aria-pressed={d===date} onClick={()=>onDate(d)}><span>{weekdayName(d)}</span><strong>{Number(d.slice(-2))}</strong>{d===today()&&<small>오늘</small>}</button><button type="button" className="icon-button" aria-label={d+'에 할 일 담기'} onClick={()=>{onDate(d);input.current?.focus();}}>+</button></header>
            <ul>{open.map(row)}</ul>{!open.length&&<p className="board-empty">{done.length?'할 일을 마쳤어요':'비워 둔 하루'}</p>}
            {!!done.length&&<details className="list-fold"><summary>완료 {done.length}</summary><ul>{done.map(row)}</ul></details>}
            {!!routine.length&&<details className="list-fold"><summary>매일 하는 일 {routine.length}</summary><ul>{routine.map(row)}</ul></details>}
          </section>;
        })}</div>
      </> : <>
      {Array.from(groups,([key,list])=><section className="list-group" key={key}><h3>{scope==='day'?<><i style={{background:palette[key]}}/>{categoryLabel(key,labels)}</>:key?dateLabel(key):'날짜 미정'}<small>{list.length}</small></h3><ul>{list.map(row)}</ul></section>)}
      {!open.length&&<p className="list-empty">{scope==='inbox'?'미뤄 둔 일이 없어요.':done.length?'이날의 할 일을 마쳤어요.':scope==='upcoming'?'다가오는 일주일에 등록한 일이 없어요.':'아직 담은 일이 없어요.'}</p>}
      {!!routines.length&&<details className="list-fold"><summary>매일 하는 일 <small>{routines.length}</small></summary><ul>{routines.map(row)}</ul></details>}
      {!!done.length&&<details className="list-fold"><summary>완료한 일 <small>{done.length}</small></summary><ul>{done.map(row)}</ul></details>}
      </>}
    </div>
    </div>
  </section>;
}
