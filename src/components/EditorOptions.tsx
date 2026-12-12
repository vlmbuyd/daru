import React, {useState} from 'react';
import {Select} from './Select';
import {categoryLabel, compactCategory, longDate, weekdayName, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {dailyLabels, isDaily, SLEEP_CHECK, validSlot, type DailyKey, type DailyTime} from '../daily';
import type {Profile} from '../profile';
import {TimePicker} from './SchedulePickers';
import {laterInSeries, once, repeatDates, type Repeat, type RepeatChoice} from '../series';
import {useImeEnter} from '../useImeEnter';
import {swatches} from './CategorySettings';
import {Icon} from './Icon';

export type NewCategory = {key: string; label: string; color: string};

export function DailyTimeEditor({slotKey, profile, value, busy, otherEdits, error, onChange, onSave, onCancel, onClose}: {
  slotKey: DailyKey; profile: Profile; value: DailyTime; busy: boolean; otherEdits: boolean; error: string;
  onChange: (value: DailyTime) => void; onSave: () => void; onCancel: () => void; onClose: () => void;
}) {
  const original = profile.daily.slots[slotKey];
  const sleep = slotKey === 'sleep';
  const label = dailyLabels[slotKey];
  const invalid = !validSlot(slotKey, {...original, ...value});
  const changed = original.start !== value.start || original.end !== value.end;
  const align = sleep && value.end !== original.end &&
    profile.routines.some(r => r.on && r.id === SLEEP_CHECK && r.time === original.end);
  return <form className="ed-daily" onSubmit={e => {
    e.preventDefault();
    if (!busy && !invalid && changed) onSave();
  }}>
    <div className="ed-top">
      <Icon name="clock" size={19} /><strong>{label} 시간</strong>
      <button type="button" className="icon-button" disabled={busy} aria-label="닫기" onClick={onClose}><Icon name="close" size={16} /></button>
    </div>
    <fieldset className="ed-daily-times" disabled={busy}>
      <div><span>{sleep ? '취침' : '시작'}</span>
        <TimePicker label={sleep ? '취침 시간' : label + ' 시작'} value={value.start} onChange={start => onChange({...value, start})} />
      </div>
      <span aria-hidden="true">–</span>
      <div><span>{sleep ? '기상' : '종료'}{sleep && value.end && value.end < value.start && <em>다음 날</em>}</span>
        <TimePicker label={sleep ? '기상 시간' : label + ' 종료'} value={value.end} onChange={end => onChange({...value, end})} />
      </div>
    </fieldset>
    <p className="muted">{original.on ? '오늘부터 반복할 시간만 바꿔요. 따로 수정했거나 완료한 일정은 그대로예요.' : '반복이 꺼져 있어요. 루틴에서 다시 켜면 이 시간으로 표시해요.'}</p>
    {otherEdits && <p>이날만 바꾼 내용은 돌아가서 따로 저장해 주세요.</p>}
    {align && !invalid && <p>취침 기록을 묻는 시간도 {value.end}로 바뀌어요.</p>}
    {invalid && <p role="alert" className="error-text">{sleep ? '취침부터 기상까지 15분에서 18시간 사이로 정해 주세요.' : '식사 시간은 같은 날에 15분 이상으로 정해 주세요.'}</p>}
    {error && <p role="alert" className="error-text">{error}</p>}
    <footer>
      <button type="button" className="ghost" disabled={busy} onClick={onCancel}>취소</button>
      <button type="submit" className="primary" disabled={busy || invalid || !changed}>반복 시간 저장</button>
    </footer>
  </form>;
}

export function AddCategory({palette, labels, onAdd, onCancel}: {
  palette: CategoryColors; labels: CategoryLabels; onAdd: (next: NewCategory) => void; onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(() => Object.values(swatches).find(c => !Object.values(palette).includes(c)) ?? swatches.파랑);
  const label = name.trim().normalize('NFC');
  const duplicate = Object.keys(palette).some(key => (compactCategory(categoryLabel(key, labels)) === compactCategory(label) || compactCategory(key) === compactCategory(label)));
  const error = duplicate ? '이미 쓰고 있는 이름이에요.' : label.includes('#') ? '이름에서 #을 빼 주세요.' : '';
  const add = () => { if (label && !error) onAdd({key: 'custom:' + crypto.randomUUID(), label, color}); };
  const enter = useImeEnter(add);
  return <div className="ed-add" role="group" aria-label="새 분류" onKeyDown={e => {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); onCancel(); }
  }}>
    <div>
      <input {...enter} aria-label="분류 이름" value={name} onChange={e => setName(e.target.value)} autoFocus maxLength={32} placeholder="예) 취미" />
      <button type="button" className="ghost small" onClick={onCancel}>닫기</button>
      <button type="button" className="primary small" onClick={add} disabled={!label || !!error}>분류 만들기</button>
    </div>
    {error && <small role="alert">{error}</small>}
    <div className="category-swatches">
      {Object.entries(swatches).map(([key, hex]) => <button key={key} type="button" aria-label={key} style={{background: hex}}
        aria-pressed={color === hex} onClick={() => setColor(hex)} />)}
      <label>직접 선택<input type="color" aria-label="새 분류 색" value={color} onChange={e => setColor(e.target.value)} /></label>
    </div>
  </div>;
}

export function RepeatOptions({draft, original, items, value, onChange}: {
  draft: Item; original: Item; items: Item[]; value: RepeatChoice; onChange: (choice: RepeatChoice) => void;
}) {
  if (draft.kind === 'note' || draft.google) return null;
  if (isDaily(original)) return null;
  if (original.seriesId) {
    const later = items.filter(x => laterInSeries(x, original));
    return <div className="ed-series"><Icon name="refresh" size={15} /><div>
      반복 일정 <small>지금 수정하는 날에만 적용돼요.</small>
      {later.length > 0 && <label><input type="checkbox" checked={!!value.stop}
        onChange={e => onChange({...once, stop: e.target.checked})} />이날 이후 미완료 일정 {later.length}개 삭제</label>}
    </div></div>;
  }
  if (!draft.date) return null;
  const dates = repeatDates(draft.date, value);
  const setMode = (mode: Repeat) => onChange(mode === 'once' ? once : {mode, count: mode === 'weekly' ? 4 : mode === 'weekdays' ? 5 : 7});
  return <div className="ed-repeat">
    <div className="ed-repeat-line"><label><Icon name="refresh" size={15} />반복
      <Select aria-label="반복 주기" value={value.mode} onChange={e => setMode(e.target.value as Repeat)}>
        <option value="once">안 함</option>
        <option value="daily">매일</option>
        <option value="weekdays">평일마다</option>
        <option value="weekly">매주 {weekdayName(draft.date)}요일</option>
      </Select>
    </label>
    {value.mode !== 'once' && <label>총 <input type="number" min={2} max={52} aria-label="반복 횟수"
      value={value.count || ''} onChange={e => onChange({...value, count: Number(e.target.value)})} />회</label>}
    </div>
    {value.mode !== 'once' && <small>{dates.length
      ? '첫날 포함 ' + dates.length + '회 · 마지막은 ' + longDate(dates.at(-1)!) + '이에요.'
      : '첫날을 포함해 2~52회로 정해 주세요.'}</small>}
  </div>;
}
