import {AnnualIcon} from './DaruObjects';
import {Select} from './Select';
import React, {useEffect, useRef, useState} from 'react';
import {ANNUAL_KINDS, annualItem, annualParts, birthdayList, type AnnualKind} from '../birthdays';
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
  const [name, setName] = useState(annualParts(initial).name);
  const [kind, setKind] = useState<AnnualKind>(annualParts(initial).kind);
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
    setName(annualParts(item).name);
    setKind(annualParts(item).kind);
    setDate(item?.date || day);
    setError('');
    setEditing(true);
  };
  const back = () => { setEditing(false); setError(''); };
  async function apply(remove = false) {
    if (busy) return;
    try {
      const next = remove ? undefined : annualItem(name, kind, date, items, before);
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
    <header><AnnualIcon item={{title: kind === '생일' || kind === '생신' || !editing ? '생일' : ''}} size={21} /><h2 id="birth-title">{editing ? before ? '챙길 날 수정' : '챙길 날 추가' : '챙길 날'}</h2>
      <button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="챙길 날 창 닫기"><Icon name="close" size={16} /></button></header>
    {!editing ? <>
      <div className="birthday-list">
        {list.map(({item, date, days}) => <button key={item.id} type="button" onClick={() => edit(item)}>
          <AnnualIcon item={item} size={23} /><span><strong>{item.title}</strong><small>{shortDate(date)}</small></span>
          <b className={days <= 7 ? 'near' : ''}>{days === 0 ? '오늘' : days === 1 ? '내일' : days + '일 뒤'}</b>
          <Icon name="right" size={15} />
        </button>)}
        {!list.length && <p>생일, 기념일처럼 매년 돌아오는 날을 적어 두면 해마다 달력에 표시돼요.</p>}
      </div>
      <footer><button type="button" className="primary" onClick={() => edit()}><Icon name="plus" size={16} />챙길 날 추가</button></footer>
    </> : <form onSubmit={e => { e.preventDefault(); void apply(); }}>
      <div className="birthday-entry">
        <Select aria-label="종류" value={kind} onChange={e => setKind(e.target.value as AnnualKind)}>{ANNUAL_KINDS.map(k => <option key={k}>{k}</option>)}</Select>
        <input className="birthday-name" maxLength={80} aria-label={kind === '직접 입력' ? '챙길 날 이름' : kind === '기념일' ? '무슨 기념일' : '이름'}
          placeholder={kind === '직접 입력' ? '예: 입사일, 할머니 기일' : kind === '기념일' ? '예: 결혼, 사귄 날' : '이름이나 별명'} value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="birthday-entry"><DatePicker label="날짜" value={date} onChange={setDate} />
        <small>매년 같은 달과 날짜에 표시돼요.</small></div>
      {date.endsWith('-02-29') && <small>2월 29일이 없는 해에는 28일에 표시해요.</small>}
      {error && <p role="alert">{error}</p>}
      <footer>
        {before && <button className="danger ghost" type="button" disabled={busy} onClick={() => void apply(true)}>지우기</button>}
        <button className="ghost" type="button" disabled={busy} onClick={initial ? onClose : back}>취소</button>
        <button className="primary" type="submit" disabled={busy || !name.trim() || !date}>저장</button>
      </footer>
    </form>}
  </dialog>;
}
