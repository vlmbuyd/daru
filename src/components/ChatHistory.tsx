import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {chatTitle, deleteChat, readDraft, renameChat, selectChat, useChats} from '../chatStore';
import {Icon} from './Icon';

const date = new Intl.DateTimeFormat('ko-KR', {month: 'short', day: 'numeric', timeZone: 'Asia/Seoul'});

export function ChatHistory({onClose}: {onClose: () => void}) {
  const {threads, active} = useChats();
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<{id: string; title: string}>();
  const [confirm, setConfirm] = useState('');
  const query = search.trim().toLowerCase();
  const searchRef = useRef<HTMLInputElement>(null);
  const rows = threads.flatMap(t => {
    const title = chatTitle(t);
    const match = query && t.entries.find(e => e.text.toLowerCase().includes(query));
    if (query && !match && !title.toLowerCase().includes(query)) return [];
    const sample = match ? match.text.slice(Math.max(0, match.text.toLowerCase().indexOf(query) - 12)) : readDraft(t.id) || t.entries.at(-1)?.text;
    return [{t, title, sample}];
  }).sort((a, b) => b.t.updated - a.t.updated);

  useEffect(() => {
    if (!edit && !confirm) searchRef.current?.focus();
  }, [edit, confirm]);
  return createPortal(
    <div className="chat-history-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="대화 기록 관리" className="chat-history"
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            if (edit || confirm) { setEdit(undefined); setConfirm(''); } else onClose();
          }
          if (event.key === 'Tab') {
            const fields = event.currentTarget.querySelectorAll<HTMLElement>('input, button:not(:disabled)');
            const first = fields[0], last = fields[fields.length - 1];
            if (event.shiftKey && event.target === first) { event.preventDefault(); last.focus(); }
            if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
          }
        }}>
        <header>
          <h2>대화 기록 관리</h2>
          <button type="button" className="icon-button" aria-label="대화 기록 관리 닫기" onClick={onClose}><Icon name="close" /></button>
        </header>
        <input ref={searchRef} type="search" aria-label="대화 검색" placeholder="제목이나 대화 내용 검색" value={search}
          onChange={e => { setSearch(e.target.value); setEdit(undefined); setConfirm(''); }} />
        <ul>
          {rows.map(({t, title, sample}) => (
            <li key={t.id} className={t.id === active ? 'is-current' : ''}>
              {edit?.id === t.id ? (
                <form onSubmit={e => { e.preventDefault(); if (edit.title.trim()) { renameChat(t.id, edit.title); setEdit(undefined); } }}>
                  <input autoFocus aria-label="대화 제목" maxLength={80} value={edit.title} onFocus={e => e.target.select()}
                    onChange={e => setEdit({id: t.id, title: e.target.value})} />
                  <button type="button" className="ghost small" onClick={() => setEdit(undefined)}>취소</button>
                  <button type="submit" disabled={!edit.title.trim()} className="primary small">저장</button>
                </form>
              ) : confirm === t.id ? (
                <div className="chat-confirm">
                  <p>‘{title}’ 대화 기록만 삭제할까요? 저장한 일정은 유지돼요.</p>
                  <button type="button" autoFocus className="ghost small" onClick={() => setConfirm('')}>취소</button>
                  <button type="button" className="ghost danger small" onClick={() => { deleteChat(t.id); setConfirm(''); }}>대화 삭제</button>
                </div>
              ) : <>
                <button type="button" className="chat-record" aria-current={active === t.id || undefined} aria-label={title}
                  onClick={() => { selectChat(t.id); onClose(); }}>
                  <strong>{title}</strong><time>{date.format(t.updated)}</time>
                  {sample && <span>{sample}</span>}
                </button>
                <button type="button" className="icon-button" aria-label={title + ' 제목 변경'} title="제목 변경"
                  onClick={() => { setConfirm(''); setEdit({id: t.id, title}); }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="m4 16 -1 5 5 -1L21 7l-4-4zM14 6l4 4"/></svg>
                </button>
                <button type="button" className="icon-button danger" aria-label={title + ' 삭제'} title="대화 삭제"
                  onClick={() => { setEdit(undefined); setConfirm(t.id); }}><Icon name="trash" size={16} /></button>
              </>}
            </li>
          ))}
          {!rows.length && <li className="muted">일치하는 대화가 없어요.</li>}
        </ul>
      </section>
    </div>, document.body
  );
}
