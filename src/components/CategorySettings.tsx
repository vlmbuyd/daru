import React, {useState} from 'react';
import {categories, categoryLabel, categoryName, compactCategory, isCustomCategory, toneDark, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {Icon} from './Icon';

type Props = {
  items: Item[];
  palette: CategoryColors;
  labels: CategoryLabels;
  onSave: (palette: CategoryColors, labels: CategoryLabels) => void;
  busy: boolean;
};
type Draft = {key: string; name: string; color: string};
export const swatches = {
  파랑: categories.공부, 보라: categories.취업, 분홍: '#D381A0', 산호색: '#D68671', 노랑: '#CEAC61',
  초록: categories.프로젝트, 하늘색: '#66B1C6', 베이지: categories['생활·식사'], 회색: categories.미분류,
};
const colors = Object.values(swatches);

export function CategorySettings({items, palette, labels, onSave, busy}: Props) {
  const [draft, setDraft] = useState<Draft>();
  const [removing, setRemoving] = useState(false);
  const keys = Object.keys(palette);
  const name = (key: string) => categoryLabel(key, labels);
  const close = () => { setDraft(undefined); setRemoving(false); };
  const open = (key: string) => setDraft({key, name: name(key), color: palette[key] ?? colors.find(c => !Object.values(palette).includes(c)) ?? colors[0]});
  const clean = draft?.name.trim().normalize('NFC') ?? '';
  const duplicate = keys.some(key => key !== draft?.key && compactCategory(name(key)) === compactCategory(clean));
  const error = duplicate ? '이미 쓰고 있는 이름이에요.' : /#/.test(clean) ? '분류 이름에서 #을 빼 주세요.' : '';

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || busy || !clean || error || removing) return;
    const key = draft.key || 'custom:' + crypto.randomUUID();
    const next = {...labels};
    if (key === clean) delete next[key];
    else next[key] = clean;
    if (clean !== name(key) || palette[key]?.toLowerCase() !== draft.color.toLowerCase())
      onSave({...palette, [key]: draft.color}, next);
    close();
  }

  function remove(key: string) {
    if (!isCustomCategory(key) || busy) return;
    const nextPalette = {...palette}, nextLabels = {...labels};
    delete nextPalette[key];
    delete nextLabels[key];
    onSave(nextPalette, nextLabels);
    close();
  }

  function edit(row: Draft) {
    const original = row.key ? name(row.key) : '새 분류';
    const defaults = (categories as CategoryColors)[row.key];
    const tone = toneDark(row.color, row.key === '생활·식사');
    const count = removing ? items.filter(x => categoryName(x.category) === row.key).length : 0;
    if (removing) return <div role="group" aria-label="분류 삭제 확인" className="category-edit" data-undo-local>
      <p>‘{original}’ 분류를 삭제할까요?</p>
      <p className="muted">{count ? `이 분류에 속한 일정과 메모 ${count}개는 ‘${name('미분류')}’에 남아요.` : '이 분류에 속한 일정이나 메모가 없어요.'}</p>
      <div className="category-actions">
        <button type="button" className="ghost small" onClick={() => setRemoving(false)}>취소</button>
        <button type="button" className="ghost small danger" disabled={busy} onClick={() => remove(row.key)}>분류 삭제</button>
      </div>
    </div>;
    return <form aria-label={original + ' 편집'} className="category-edit" onSubmit={save} data-undo-local
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); close(); } }}>
      <div className="category-inputs">
        <input aria-label="분류 이름" autoFocus required maxLength={32} placeholder="분류 이름" value={row.name}
          aria-invalid={!!error} onChange={e => setDraft({...row, name: e.target.value})} />
        <span className="category-preview" style={{background: tone.bg, color: tone.text, borderColor: tone.border}}>{clean || original}</span>
      </div>
      {error ? <small role="alert" className="danger">{error}</small> : clean &&
        <small className="muted">채팅에서 일정 뒤에 #{clean.replace(/\s/g, '')} 태그를 붙이면 이 분류로 저장해요.</small>}
      <div className="category-swatches" role="group" aria-label="분류 색">
        {Object.entries(swatches).map(([label, color]) => <button key={color} type="button" aria-label={label} title={label} style={{background: color}}
          aria-pressed={color.toLowerCase() === row.color.toLowerCase()} onClick={() => setDraft({...row, color})} />)}
        <label>직접 선택<input type="color" aria-label={original + ' 색'} value={row.color} onChange={e => setDraft({...row, color: e.target.value})} /></label>
      </div>
      <div className="category-actions">
        {defaults && <button className="link" type="button" onClick={() => setDraft({...row, name: row.key, color: defaults})}>기본값으로</button>}
        {isCustomCategory(row.key) && <button className="link danger" type="button" onClick={() => setRemoving(true)}>분류 삭제</button>}
        <button className="ghost small" type="button" onClick={close}>취소</button>
        <button className="primary small" type="submit" disabled={busy || !clean || !!error}>저장</button>
      </div>
    </form>;
  }

  return <section className="category-settings" aria-labelledby="set-colors">
    <div className="setting-row">
      <h3 id="set-colors">분류 이름과 색</h3>
      <button className="ghost small" type="button" disabled={busy || !!draft} onClick={() => open('')}><Icon name="plus" size={14} />분류 추가</button>
    </div>
    <p className="muted">이름과 색을 바꾸면 시간표, 달력, 통계에 함께 반영돼요. 일정마다 따로 지정한 색은 바뀌지 않아요.</p>
    {draft && !draft.key && edit(draft)}
    <ul className="category-list">{keys.map(key =>
      <li key={key}>{draft?.key === key ? edit(draft) :
        <button type="button" className="category-row" aria-label={name(key) + ' 분류 수정'} disabled={busy || !!draft} onClick={() => open(key)}>
          <i style={{background: palette[key]}} aria-hidden="true" /><span>{name(key)}</span><small>수정</small>
        </button>}
      </li>
    )}</ul>
  </section>;
}
