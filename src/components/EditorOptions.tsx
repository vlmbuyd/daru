import React, {useState} from 'react';
import {categoryLabel, compactCategory, longDate, weekdayName, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {isDaily} from '../daily';
import {laterInSeries, once, repeatDates, type Repeat, type RepeatChoice} from '../series';
import {useImeEnter} from '../useImeEnter';
import {swatches} from './CategorySettings';
import {Icon} from './Icon';

export type NewCategory = {key: string; label: string; color: string};

export function AddCategory({palette, labels, onAdd, onCancel}: {
  palette: CategoryColors; labels: CategoryLabels; onAdd: (next: NewCategory) => void; onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(() => Object.values(swatches).find(c => !Object.values(palette).includes(c)) ?? swatches.파랑);
  const label = name.trim().normalize('NFC');
  const duplicate = Object.keys(palette).some(key => compactCategory(categoryLabel(key, labels)) === compactCategory(label));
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
  if (isDaily(original)) return <div className="ed-series"><Icon name="refresh" size={15} />
    <div>매일 반복 <small>이날만 바뀌어요. 매일 같은 시간으로 바꾸려면 루틴에서 설정하세요.</small></div></div>;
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
      <select aria-label="반복 주기" value={value.mode} onChange={e => setMode(e.target.value as Repeat)}>
        <option value="once">안 함</option>
        <option value="daily">매일</option>
        <option value="weekdays">평일마다</option>
        <option value="weekly">매주 {weekdayName(draft.date)}요일</option>
      </select>
    </label>
    {value.mode !== 'once' && <label>총 <input type="number" min={2} max={52} aria-label="반복 횟수"
      value={value.count || ''} onChange={e => onChange({...value, count: Number(e.target.value)})} />회</label>}
    </div>
    {value.mode !== 'once' && <small>{dates.length
      ? '첫날 포함 ' + dates.length + '회 · 마지막은 ' + longDate(dates.at(-1)!) + '이에요.'
      : '첫날을 포함해 2~52회로 정해 주세요.'}</small>}
  </div>;
}
