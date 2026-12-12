import React, {useState} from 'react';
import {addMemory, refreshMemory, type Memory} from '../profile';
import {useProfile} from '../useProfile';
import type {Item} from '../domain';
import {Icon} from './Icon';

/** What Daru remembers about the person: learned from the records daily, plus what they wrote. */
export function MemoryField({items}: {items: Item[]}) {
  const {profile, save} = useProfile();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{id: string; text: string} | null>(null);
  const [notice, setNotice] = useState('');
  const archived = profile.memory.filter(m => m.archived);
  const mine = profile.memory.filter(m => m.source !== 'auto' && !m.archived);
  const learned = profile.memory.filter(m => m.source === 'auto' && !m.archived);

  const forget = (m: Memory) => save(p => ({
    ...p, memory: p.memory.filter(x => x.id !== m.id),
    hidden: m.source === 'auto' ? [...p.hidden, m.id.replace(/^auto:/, '')] : p.hidden,
  }));
  const add = async () => {
    const next = addMemory(profile,text);
    if (next === profile) {setNotice('개인적인 습관이나 계속하는 활동을 적어 주세요. 작업 지시와 답변 방식은 여기서 기억하지 않아요.');return;}
    if (await save(next)) {setText('');setNotice('기억했어요.');}
  };
  const commitEdit = () => {
    if (!editing) return;
    const value = editing.text.trim();
    void save(p => ({...p, memory: value ? p.memory.map(m => m.id === editing.id ? {...m, text: value.slice(0, 300), at: new Date().toISOString()} : m) : p.memory.filter(m => m.id !== editing.id)}));
    setEditing(null);
  };

  const row = (m: Memory) => (
    <li key={m.id} className={`memory-row is-${m.source}`}>
      <span className="memory-kind">{m.archived ? (m.archived === 'ended' ? '끝난 활동' : '작업 지시') : m.source === 'auto' ? '기록에서' : m.source === 'conversation' ? '대화에서' : '내가 적음'}</span>
      {editing?.id === m.id ? (
        <input aria-label="기억 고치기" value={editing.text} autoFocus
          onChange={e => setEditing({id: m.id, text: e.target.value})}
          onBlur={commitEdit}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) commitEdit(); if (e.key === 'Escape') setEditing(null); }} />
      ) : (
        <p>{m.text}</p>
      )}
      <span className="memory-acts">
        {m.source !== 'auto' && !m.archived && editing?.id !== m.id &&
          <button type="button" className="link" onClick={() => setEditing({id: m.id, text: m.text})}>고치기</button>}
        <button type="button" className="icon-button" aria-label={`${m.text} 잊기`} title="잊기" onClick={() => void forget(m)}><Icon name="close" size={13} /></button>
      </span>
    </li>
  );

  return (
    <div className="memory">
      <p className="muted">생활 패턴과 꾸준히 하는 활동을 기억해요. 한 번 요청한 작업과 분류 수정은 기억에 넣지 않아요. 기록에서 배운 패턴은 하루에 한 번 갱신해요{profile.learnedAt ? ` (마지막 ${profile.learnedAt})` : ''}. 끝난 활동은 종료 기록이나 대화에 따라 정리해요.</p>
      <form className="memory-add" onSubmit={e => { e.preventDefault(); add(); }}>
        <input aria-label="기억할 것" value={text} placeholder="예) 평일 오전에는 알고리즘 공부를 해요" maxLength={300} onChange={e => setText(e.target.value)} />
        <button type="submit" className="primary small" disabled={!text.trim()}>기억하기</button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {mine.length > 0 && <ul className="memory-list">{mine.map(row)}</ul>}
      <div className="memory-head">
        <h3>기록에서 배운 것</h3>
        <button type="button" className="ghost small" onClick={() => void save(p => refreshMemory(p, items))}>지금 다시 배우기</button>
      </div>
      {learned.length ? <ul className="memory-list">{learned.map(row)}</ul> : <p className="muted">아직 배운 게 없어요. 일정을 끝내고 기록이 쌓이면 채워져요.</p>}
      {archived.length > 0 && <details><summary>정리한 기억 {archived.length}개</summary><p className="muted">작업 지시와 끝난 활동은 보관만 하고 계획에 참고하지 않아요.</p><ul className="memory-list">{archived.map(row)}</ul></details>}
      {profile.hidden.length > 0 && (
        <button type="button" className="link" onClick={() => void save(p => refreshMemory({...p, hidden: []}, items))}>잊은 항목 {profile.hidden.length}개 다시 배우기</button>
      )}
    </div>
  );
}
