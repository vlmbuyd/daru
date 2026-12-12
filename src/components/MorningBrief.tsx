import React, {useEffect, useRef, useState} from 'react';
import {deadlineTime, isDue, longDate, nowMinutes, type Item} from '../domain';
import {routineIcon} from '../daily';
import {displayName, type Profile} from '../profile';
import {byTime, urgency} from '../rules';
import {MorningSettings} from './RoutinesView';
import type {Prefs} from '../prefs';
import {Mascot} from './Mascot';
import {Icon} from './Icon';
import {isBirthday, birthdaysNear} from '../birthdays';
import {canPlanItem} from './ChatPlanner';

export function MorningBrief({items, profile, day, onClose, onPlan, morningSettings, onMorningChange}: {
  items: Item[]; profile: Profile; day: string; onClose: () => void;
  onPlan: (ids: string[]) => Promise<boolean>; morningSettings?: Prefs['morning']; onMorningChange?: (value: Prefs['morning']) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const open = birthdaysNear(items, day).filter(x => !x.done && !x.routine && !routineIcon(x));
  const scheduled = open.filter(x => x.date === day).sort(byTime);
  const missed = open.filter(x => canPlanItem(x, day) && x.date !== day).sort((a,b) => urgency(b,day)-urgency(a,day));
  const due = scheduled.filter(isDue);
  const hour = nowMinutes() / 60;
  const greeting = hour < 12 ? '좋은 아침이에요' : hour < 18 ? '좋은 오후예요' : '좋은 저녁이에요';
  useEffect(() => { const el=dialog.current; if(typeof el?.showModal==='function') el.showModal(); else el?.setAttribute('open',''); }, []);
  const row = (x: Item) => <li key={x.id}><label className={canPlanItem(x, day) ? 'can-plan' : ''}>
    {canPlanItem(x, day) ? <input type="checkbox" aria-label={x.title+' 오늘 배치'} checked={selected.includes(x.id)}
      onChange={() => setSelected(ids => ids.includes(x.id) ? ids.filter(id=>id!==x.id) : [...ids,x.id])}/>
      : <Icon name={isBirthday(x)?'cake':'clock'} size={15}/>}
    <span>{x.title}</span>{isDue(x)&&<b>마감</b>}{deadlineTime(x)&&<time>{deadlineTime(x)}</time>}
  </label></li>;
  return <dialog ref={dialog} className="morning" role="dialog" aria-modal="true" aria-labelledby="morning-title"
    onCancel={e=>{e.preventDefault();if(!saving)onClose();}}
    onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();if(!saving)onClose();}}}>
    <header><span>{longDate(day)}</span>
      {morningSettings&&<button type="button" className="link" aria-expanded={settingsOpen} onClick={()=>setSettingsOpen(v=>!v)}>브리핑 시각</button>}
      <button type="button" className="icon-button" disabled={saving} aria-label="브리핑 닫기" onClick={onClose}><Icon name="close" size={17}/></button>
    </header>
    {settingsOpen&&<div className="morning-settings"><MorningSettings compact morning={morningSettings} onMorningChange={onMorningChange}/></div>}
    <div className="morning-body">
      <div className="morning-intro"><div className="morning-face" aria-hidden="true"><i/><Mascot size={62} mood="happy"/></div>
        <div><h2 id="morning-title">{displayName(profile.name)+greeting}</h2><p>{due.length?'오늘 마감인 일이 '+due.length+'건 있어요.':scheduled.length?'오늘 남은 일정은 '+scheduled.length+'개예요.':'오늘은 아직 남은 일정이 없어요.'}</p></div>
      </div>
      <section><h3>오늘 일정 <span>{scheduled.length}</span></h3>{scheduled.length?<ul>{scheduled.map(row)}</ul>:<p>비서와 함께 오늘을 계획해 보세요.</p>}</section>
      <section><h3>아직 남은 일 <span>{missed.length}</span></h3>{missed.length?<ul>{missed.map(row)}</ul>:<p>미뤄 둔 할 일이나 메모가 없어요.</p>}</section>
      <p className="morning-hint">오늘 하고 싶은 일을 고르면, 비서와 함께 보는 시간표에서 정리할 수 있어요.</p>
      {error&&<p className="morning-error" role="alert">{error}</p>}
    </div>
    <footer><button type="button" className="ghost" onClick={onClose} disabled={saving}>나중에</button>
      <button type="button" className="primary" disabled={saving} onClick={async()=>{setSaving(true);try{if(!await onPlan(selected))setError('저장하지 못했어요. 다시 시도해 주세요.');}finally{setSaving(false);}}}>오늘 할 일 정리하기 <Icon name="right" size={16}/></button>
    </footer>
  </dialog>;
}
