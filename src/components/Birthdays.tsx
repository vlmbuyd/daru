import {BirthdayIcon} from './DaruObjects';
import {Select} from './Select';
import React, {useEffect, useRef, useState} from 'react';
import {birthdayItem, birthdayList} from '../birthdays';
import {shortDate, type Item} from '../domain';
import {DatePicker} from './SchedulePickers';
import {Icon} from './Icon';

type Props = {
  items: Item[]; day: string; initial?: Item; onClose: () => void;
  save: (target: Item | undefined, next?: Item) => Promise<boolean>;
};

export function Birthdays({items, day, initial, onClose, save}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(!!initial);
  const [before, setBefore] = useState(initial);
  const [name, setName] = useState(initial?.title.replace(/\s*(생일|생신)$/, '') ?? '');
  const [suffix, setSuffix] = useState<'생일' | '생신'>(initial?.title.endsWith('생신') ? '생신' : '생일');
  const [date, setDate] = useState(initial?.date || day);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = birthdayList(items, day);
  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal(); else el.open = true;
    return () => el.close?.();
  }, []);
  useEffect(() => { if (editing) dialog.current?.querySelector<HTMLInputElement>('.birthday-name')?.focus(); }, [editing]);
  const edit = (item?: Item) => {
    setBefore(item);
    setName(item?.title.replace(/\s*(생일|생신)$/, '') ?? '');
    setSuffix(item?.title.endsWith('생신') ? '생신' : '생일');
    setDate(item?.date || day);
    setError('');
    setEditing(true);
  };
  const back = () => { setEditing(false); setError(''); };
  async function apply(remove = false) {
    if (busy) return;
    try {
      const next = remove ? undefined : birthdayItem(name, suffix, date, items, before);
      setBusy(true);
      if (await save(before, next)) {
        if (initial) onClose(); else back();
      } else setError('저장하지 못했어요. 목록을 다시 열어 확인해 주세요.');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="birthdays" aria-labelledby="birth-title" aria-modal="true"
    onClick={e => {
      if (busy || e.target !== e.currentTarget) return;
      const box = e.currentTarget.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX >= box.right || e.clientY < box.top || e.clientY >= box.bottom) onClose();
    }}
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
    onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) onClose(); } }}>
    <header><BirthdayIcon size={21} /><h2 id="birth-title">{editing ? before ? '생일 수정' : '생일 추가' : '다가오는 생일'}</h2>
      <button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="생일 창 닫기"><Icon name="close" size={16} /></button></header>
    {!editing ? <>
      <div className="birthday-list">
        {list.map(({item, date, days}) => <button key={item.id} type="button" onClick={() => edit(item)}>
          <BirthdayIcon size={23} /><span><strong>{item.title}</strong><small>{shortDate(date)}</small></span>
          <b className={days <= 7 ? 'near' : ''}>{days === 0 ? '오늘' : days === 1 ? '내일' : days + '일 뒤'}</b>
          <Icon name="right" size={15} />
        </button>)}
        {!list.length && <p>한 번 등록하면 매년 달력에 표시돼요.</p>}
      </div>
      <footer><button type="button" className="primary" onClick={() => edit()}><Icon name="plus" size={16} />생일 추가</button></footer>
    </> : <form onSubmit={e => { e.preventDefault(); void apply(); }}>
      <div className="birthday-entry">
        <input className="birthday-name" maxLength={80} aria-label="이름" placeholder="이름이나 별명" value={name} onChange={e => setName(e.target.value)} />
        <Select aria-label="호칭" value={suffix} onChange={e => setSuffix(e.target.value as '생일' | '생신')}><option>생일</option><option>생신</option></Select>
      </div>
      <div className="birthday-entry"><DatePicker label="생일 날짜" value={date} onChange={setDate} />
        <small>매년 같은 달과 날짜에 표시돼요.</small></div>
      {date.endsWith('-02-29') && <small>2월 29일이 없는 해에는 28일에 표시해요.</small>}
      {error && <p role="alert">{error}</p>}
      <footer>
        {before && <button className="danger ghost" type="button" disabled={busy} onClick={() => void apply(true)}>생일 삭제</button>}
        <button className="ghost" type="button" disabled={busy} onClick={initial ? onClose : back}>취소</button>
        <button className="primary" type="submit" disabled={busy || !name.trim() || !date}>저장</button>
      </footer>
    </form>}
  </dialog>;
}
