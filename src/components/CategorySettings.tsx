import React, {useState} from 'react';
import {categories, categoryLabel, categoryName, compactCategory, isCustomCategory, toneDark, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {Icon} from './Icon';

type Props = {
  items: Item[];
  palette: CategoryColors;
  labels: CategoryLabels;
  onSave: (palette: CategoryColors, labels: CategoryLabels) => void;
  /** Saves records, for clearing colors picked on single items. */
  onItems?: (next: Item[]) => Promise<boolean>;
  busy: boolean;
};
type Draft = {key: string; name: string; color: string};
export const swatches = {
  파랑: categories.공부, 보라: categories.취업, 분홍: '#CE8FAC', 산호색: '#D49280', 노랑: '#B5A465',
  초록: categories.프로젝트, 하늘색: '#6BAED1', 베이지: categories['생활·식사'], 회색: categories.미분류,
};
const colors = Object.values(swatches);

/** Whole color sets. 미분류 keeps its gray; the others take the colors in list order. */
export const themes: {name: string; colors: string[]}[] = [
  {name: '기본', colors: []},
  {name: '차분하게', colors: ['#7F93B8', '#9A8DB5', '#7FA391', '#8FA6AE', '#C49AA3', '#B49C83', '#A6A08A', '#9C8FA0']},
  {name: '선명하게', colors: ['#5B8DEF', '#A06CE0', '#3FB27F', '#40B3D1', '#E07A9B', '#E39A4C', '#D6B23F', '#E0705F']},
  {name: '파스텔', colors: ['#9FB7EE', '#C3A9E8', '#93D3B5', '#A3D7E8', '#F0B3C6', '#F2C59B', '#E6D79B', '#F2A99B']},
];
export function themePalette(palette: CategoryColors, theme: typeof themes[number]): CategoryColors {
  const next: CategoryColors = {};
  let i = 0;
  for (const key of Object.keys(palette)) {
    const fallback = (categories as CategoryColors)[key];
    if (key === '미분류') next[key] = categories.미분류;
    else if (!theme.colors.length) next[key] = fallback ?? colors[i++ % colors.length];
    else next[key] = theme.colors[i++ % theme.colors.length];
  }
  return next;
}
const same = (a: CategoryColors, b: CategoryColors) => Object.keys(a).every(k => a[k]?.toLowerCase() === b[k]?.toLowerCase());

/** Every category in one form: pick a color set, rename and recolor, then save once. */
function BulkEdit({items, palette, labels, busy, onSave, onItems, onClose}: Omit<Props, 'onSave'> & {
  onSave: Props['onSave']; onClose: () => void}) {
  const keys = Object.keys(palette);
  const [colorsDraft, setColors] = useState<CategoryColors>(() => ({...palette}));
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(keys.map(k => [k, categoryLabel(k, labels)])));
  const [reset, setReset] = useState(false);
  const [saving, setSaving] = useState(false);
  const own = items.filter(x => x.color && !x.google?.readOnly);
  const clean = (k: string) => names[k].trim().normalize('NFC');
  const errorOf = (k: string) => !clean(k) ? '이름을 적어 주세요.' : /#/.test(clean(k)) ? '#을 빼 주세요.'
    : keys.some(o => o !== k && compactCategory(clean(o)) === compactCategory(clean(k))) ? '이름이 겹쳐요.' : '';
  const invalid = keys.some(k => errorOf(k));
  async function save() {
    if (busy || saving || invalid) return;
    setSaving(true);
    try {
      if (reset && own.length && onItems) {
        const ok = await onItems(items.map(x => {
          if (!x.color || x.google?.readOnly) return x;
          const next = {...x, updatedAt: new Date().toISOString()};
          delete next.color;
          return next;
        }));
        if (!ok) return;
      }
      const nextLabels = {...labels};
      for (const k of keys) {
        if (clean(k) === k) delete nextLabels[k];
        else nextLabels[k] = clean(k);
      }
      onSave(colorsDraft, nextLabels);
      onClose();
    } finally { setSaving(false); }
  }
  return <div className="category-bulk" role="group" aria-label="분류 한꺼번에 바꾸기" data-undo-local
    onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); onClose(); } }}>
    <div className="category-themes" role="group" aria-label="색 조합">
      {themes.map(t => {
        const set = themePalette(palette, t);
        return <button key={t.name} type="button" aria-pressed={same(set, colorsDraft)} onClick={() => setColors(set)}>
          <span aria-hidden="true">{keys.slice(0, 6).map(k => <i key={k} style={{background: set[k]}} />)}</span>{t.name}
        </button>;
      })}
    </div>
    <ul className="category-bulk-list">{keys.map(k => {
      const tone = toneDark(colorsDraft[k]);
      const error = errorOf(k);
      return <li key={k}>
        <input type="color" aria-label={categoryLabel(k, labels) + ' 색'} value={colorsDraft[k]} onChange={e => setColors(c => ({...c, [k]: e.target.value}))} />
        <input aria-label={categoryLabel(k, labels) + ' 이름'} maxLength={32} value={names[k]} aria-invalid={!!error}
          onChange={e => setNames(n => ({...n, [k]: e.target.value}))} />
        <span className="category-preview" style={{background: tone.bg, color: tone.text, borderColor: tone.border}}>{clean(k) || '이름 없음'}</span>
        {error && <small role="alert" className="danger">{error}</small>}
      </li>;
    })}</ul>
    {own.length > 0 && onItems && <label className="category-reset">
      <input type="checkbox" checked={reset} onChange={e => setReset(e.target.checked)} />
      일정마다 따로 고른 색 {own.length}개도 분류 색으로 맞추기
    </label>}
    <div className="category-actions">
      <button className="ghost small" type="button" onClick={onClose}>취소</button>
      <button className="primary small" type="button" disabled={busy || saving || invalid} onClick={() => void save()}>모두 저장</button>
    </div>
  </div>;
}

export function CategorySettings({items, palette, labels, onSave, onItems, busy}: Props) {
  const [draft, setDraft] = useState<Draft>();
  const [bulk, setBulk] = useState(false);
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
    const tone = toneDark(row.color);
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
      <div className="row">
        <button className="ghost small" type="button" disabled={busy || !!draft || bulk} onClick={() => setBulk(true)}><Icon name="sliders" size={14} />한꺼번에 바꾸기</button>
        <button className="ghost small" type="button" disabled={busy || !!draft || bulk} onClick={() => open('')}><Icon name="plus" size={14} />분류 추가</button>
      </div>
    </div>
    <p className="muted">이름과 색을 바꾸면 시간표, 달력, 통계에 함께 반영돼요. 색 조합을 고르거나 모든 분류를 한 화면에서 바꿀 수 있어요.</p>
    {bulk && <BulkEdit items={items} palette={palette} labels={labels} busy={busy} onSave={onSave} onItems={onItems} onClose={() => setBulk(false)} />}
    {draft && !draft.key && edit(draft)}
    {!bulk && <ul className="category-list">{keys.map(key =>
      <li key={key}>{draft?.key === key ? edit(draft) :
        <button type="button" className="category-row" aria-label={name(key) + ' 분류 수정'} disabled={busy || !!draft} onClick={() => open(key)}>
          <i style={{background: palette[key]}} aria-hidden="true" /><span>{name(key)}</span><small>수정</small>
        </button>}
      </li>
    )}</ul>}
  </section>;
}
