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
  const mine = profile.memory.filter(m => m.source === 'me');
  const learned = profile.memory.filter(m => m.source === 'auto');

  const forget = (m: Memory) => save(p => ({
    ...p, memory: p.memory.filter(x => x.id !== m.id),
    hidden: m.source === 'auto' ? [...p.hidden, m.id.replace(/^auto:/, '')] : p.hidden,
  }));
  const add = () => { if (text.trim()) { void save(p => addMemory(p, text)); setText(''); } };
  const commitEdit = () => {
    if (!editing) return;
    const value = editing.text.trim();
    void save(p => ({...p, memory: value ? p.memory.map(m => m.id === editing.id ? {...m, text: value.slice(0, 300), at: new Date().toISOString()} : m) : p.memory.filter(m => m.id !== editing.id)}));
    setEditing(null);
  };

  const row = (m: Memory) => (
    <li key={m.id} className={`memory-row is-${m.source}`}>
      <span className="memory-kind">{m.source === 'auto' ? '기록에서' : '내가 적음'}</span>
      {editing?.id === m.id ? (
        <input aria-label="기억 고치기" value={editing.text} autoFocus
          onChange={e => setEditing({id: m.id, text: e.target.value})}
          onBlur={commitEdit}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) commitEdit(); if (e.key === 'Escape') setEditing(null); }} />
      ) : (
        <p>{m.text}</p>
      )}
      <span className="memory-acts">
        {m.source === 'me' && editing?.id !== m.id &&
          <button type="button" className="link" onClick={() => setEditing({id: m.id, text: m.text})}>고치기</button>}
        <button type="button" className="icon-button" aria-label={`${m.text} 잊기`} title="잊기" onClick={() => void forget(m)}><Icon name="close" size={13} /></button>
      </span>
    </li>
  );

  return (
    <div className="memory">
      <p className="muted">채팅, ChatGPT, Claude, MCP로 연결한 모든 AI가 이 기억을 보고 계획을 세워요. 기록에서 배운 내용은 하루에 한 번 새로 고쳐요{profile.learnedAt ? ` (마지막 ${profile.learnedAt})` : ''}. 채팅에서 「기억해: …」라고 말해도 저장돼요.</p>
      <form className="memory-add" onSubmit={e => { e.preventDefault(); add(); }}>
        <input aria-label="기억할 것" value={text} placeholder="예) 평일 오전에는 알고리즘 공부를 해요" maxLength={300} onChange={e => setText(e.target.value)} />
        <button type="submit" className="primary small" disabled={!text.trim()}>기억하기</button>
      </form>
      {mine.length > 0 && <ul className="memory-list">{mine.map(row)}</ul>}
      <div className="memory-head">
        <h3>기록에서 배운 것</h3>
        <button type="button" className="ghost small" onClick={() => void save(p => refreshMemory(p, items))}>지금 다시 배우기</button>
      </div>
      {learned.length ? <ul className="memory-list">{learned.map(row)}</ul> : <p className="muted">아직 배운 게 없어요. 일정을 끝내고 기록이 쌓이면 채워져요.</p>}
      {profile.hidden.length > 0 && (
        <button type="button" className="link" onClick={() => void save(p => refreshMemory({...p, hidden: []}, items))}>잊은 항목 {profile.hidden.length}개 다시 배우기</button>
      )}
    </div>
  );
}
