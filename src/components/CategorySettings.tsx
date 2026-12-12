import React, {useState} from 'react';
import {builtinLabels, categories, categoryKey, categoryLabel, compactCategory, isCategoryIcon, isCustomCategory, toneDark, type CategoryColors, type CategoryIcons, type CategoryLabels, type Item} from '../domain';
import {iconChoices, iconFor, moveToCategory, nextColor, swatches} from '../categoryOps';
import {Icon} from './Icon';
import {Select} from './Select';
import {IconGlyph} from './CategoryIcon';
import {drawIcon} from '../iconDraw';
import {lineIconNames, lineIcons} from '../lineIcons';

export {swatches};

/** 을 after a final consonant, 를 otherwise. */
const objectParticle = (word: string) => {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xAC00;
  return code >= 0 && code <= 11171 && code % 28 ? '을' : '를';
};

type Props = {
  items: Item[];
  palette: CategoryColors;
  labels: CategoryLabels;
  icons?: CategoryIcons;
  onSave: (palette: CategoryColors, labels: CategoryLabels, icons: CategoryIcons) => void;
  /** Saves records, for moving them between categories or clearing colors picked on single items. */
  onItems?: (next: Item[]) => Promise<boolean>;
  busy: boolean;
  /** Settings page shows a heading; the dialog has its own. */
  heading?: boolean;
};
type Draft = {key: string; name: string; color: string; icon: string};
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
function BulkEdit({items, palette, labels, icons = {}, busy, onSave, onItems, onClose}: Props & {onClose: () => void}) {
  const keys = Object.keys(palette);
  const [colorsDraft, setColors] = useState<CategoryColors>(() => ({...palette}));
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(keys.map(k => [k, categoryLabel(k, labels)])));
  const [reset, setReset] = useState(false);
  const [saving, setSaving] = useState(false);
  const own = items.filter(x => x.color && !x.google?.readOnly);
  const clean = (k: string) => names[k].trim().normalize('NFC');
  const errorOf = (k: string) => !clean(k) ? '이름을 적어 주세요.' : /#/.test(clean(k)) ? '#은 뺄게요. 이름만 적어 주세요.'
    : keys.some(o => o !== k && compactCategory(clean(o)) === compactCategory(clean(k))) ? '다른 분류와 이름이 같아요.' : '';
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
        if (clean(k) === (builtinLabels[k] ?? k)) delete nextLabels[k];
        else nextLabels[k] = clean(k);
      }
      onSave(colorsDraft, nextLabels, icons);
      onClose();
    } finally { setSaving(false); }
  }
  return <div className="category-bulk" role="group" aria-label="분류 한 번에 편집" data-undo-local
    onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
    <p className="muted">색 조합을 고르면 모든 분류의 색이 함께 바뀌어요. 이름도 여기서 한 번에 고칠 수 있어요.</p>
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
        <span className="category-preview" style={{background: tone.bg, color: tone.text, borderColor: tone.border}}>{icons[k] && <IconGlyph icon={icons[k]} />}{clean(k) || '이름 없음'}</span>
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

function IconPicker({value, name, onChange}: {value: string; name: string; onChange: (icon: string) => void}) {
  const [typed, setTyped] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [note, setNote] = useState('');
  const [drawn, setDrawn] = useState(value.startsWith('svg:') ? value : '');
  const suggested = iconFor(name);
  async function draw() {
    setDrawing(true); setNote('');
    const result = await drawIcon(name);
    setDrawing(false);
    if ('error' in result) { setNote(result.error); return; }
    setDrawn(result.icon); onChange(result.icon);
  }
  return <div className="category-icon-picker">
    <div className="category-icons is-line" role="group" aria-label="기본 아이콘">
      <button type="button" className="icon-none" aria-pressed={!value} aria-label="아이콘 없음" title="아이콘 없음" onClick={() => onChange('')}>없음</button>
      {lineIconNames.map(key => {
        const icon = 'line:' + key;
        return <button key={key} type="button" aria-pressed={value === icon} aria-label={lineIcons[key].label + ' 아이콘'}
          title={icon === suggested ? lineIcons[key].label + ' · 이름에 어울리는 아이콘' : lineIcons[key].label}
          className={icon === suggested ? 'is-suggested' : undefined} onClick={() => onChange(icon)}><IconGlyph icon={icon} className="pick-glyph" /></button>;
      })}
      {drawn && <button type="button" aria-pressed={value === drawn} aria-label="새로 그린 아이콘" title="새로 그린 아이콘" onClick={() => onChange(drawn)}>
        <IconGlyph icon={drawn} className="pick-glyph" /></button>}
      <button type="button" className="icon-draw" disabled={drawing || !name} onClick={() => void draw()}
        title="연결한 ChatGPT나 Claude가 분류 이름에 맞는 선 아이콘을 그려요.">
        <Icon name="spark" size={13} />{drawing ? '그리는 중…' : drawn ? '다시 그리기' : 'AI로 그리기'}
      </button>
    </div>
    {note && <p className="muted category-icon-note" role="status">{note}</p>}
    <div className="category-icons" role="group" aria-label="이모지">
      {iconChoices.map(icon => <button key={icon} type="button" aria-pressed={value === icon} aria-label={icon + ' 아이콘'} onClick={() => onChange(icon)}>{icon}</button>)}
      <label className="icon-own">직접 입력
        <input aria-label="이모지 직접 입력" maxLength={16} placeholder="🙂" value={typed} onChange={e => {
          const v = e.target.value.trim();
          setTyped(e.target.value);
          if (isCategoryIcon(v) && !v.includes(':')) onChange(v);
        }} />
      </label>
    </div>
  </div>;
}

export function CategorySettings({items, palette, labels, icons = {}, onSave, onItems, busy, heading = true}: Props) {
  const [draft, setDraft] = useState<Draft>();
  const [bulk, setBulk] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [target, setTarget] = useState('');
  const [moved, setMoved] = useState('');
  const keys = Object.keys(palette);
  const name = (key: string) => categoryLabel(key, labels);
  const counts = new Map<string, number>();
  for (const x of items) if (!x.google?.readOnly) counts.set(categoryKey(x.category, palette), (counts.get(categoryKey(x.category, palette)) ?? 0) + 1);
  const close = () => { setDraft(undefined); setRemoving(false); setTarget(''); };
  const open = (key: string) => { setMoved(''); setDraft({key, name: name(key), color: palette[key] ?? nextColor(palette), icon: icons[key] ?? ''}); };
  const clean = draft?.name.trim().normalize('NFC') ?? '';
  const duplicate = keys.some(key => key !== draft?.key && (compactCategory(name(key)) === compactCategory(clean) || compactCategory(key) === compactCategory(clean)));
  const error = duplicate ? '이미 있는 분류 이름이에요.' : /#/.test(clean) ? '#은 뺄게요. 이름만 적어 주세요.' : '';

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || busy || !clean || error || removing) return;
    const key = draft.key || 'custom:' + crypto.randomUUID();
    const nextLabels = {...labels}, nextIcons = {...icons};
    if ((builtinLabels[key] ?? key) === clean) delete nextLabels[key];
    else nextLabels[key] = clean;
    if (draft.icon) nextIcons[key] = draft.icon;
    else delete nextIcons[key];
    if (clean !== name(key) || palette[key]?.toLowerCase() !== draft.color.toLowerCase() || (icons[key] ?? '') !== draft.icon)
      onSave({...palette, [key]: draft.color}, nextLabels, nextIcons);
    close();
  }

  function remove(key: string) {
    if (!isCustomCategory(key) || busy) return;
    const nextPalette = {...palette}, nextLabels = {...labels}, nextIcons = {...icons};
    delete nextPalette[key];
    delete nextLabels[key];
    delete nextIcons[key];
    onSave(nextPalette, nextLabels, nextIcons);
    close();
  }

  async function move(from: string) {
    if (!onItems || !target || busy) return;
    const {next, previous} = moveToCategory(items, palette, target, x => categoryKey(x.category, palette) === from);
    if (!previous.length) return;
    if (await onItems(next)) setMoved(`${previous.length}개를 ‘${name(target)}’로 옮겼어요.`);
  }

  function edit(row: Draft) {
    const original = row.key ? name(row.key) : '새 분류';
    const defaults = (categories as CategoryColors)[row.key];
    const tone = toneDark(row.color);
    const count = row.key ? counts.get(row.key) ?? 0 : 0;
    if (removing) return <div role="group" aria-label="분류 삭제 확인" className="category-edit" data-undo-local>
      <p>‘{original}’ 분류를 지울까요?</p>
      <p className="muted">{count ? `이 분류의 일정 ${count}개는 지워지지 않고 ‘${name('미분류')}’로 보여요. 먼저 다른 분류로 옮길 수도 있어요.` : '이 분류에 속한 일정은 없어요.'}</p>
      <div className="category-actions">
        <button type="button" className="ghost small" onClick={() => setRemoving(false)}>취소</button>
        <button type="button" className="ghost small danger" disabled={busy} onClick={() => remove(row.key)}>분류 지우기</button>
      </div>
    </div>;
    return <form aria-label={original + ' 편집'} className="category-edit" onSubmit={save} data-undo-local
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <div className="category-inputs">
        <input aria-label="분류 이름" autoFocus required maxLength={32} placeholder="예: 커피챗, 업무" value={row.name}
          aria-invalid={!!error} onChange={e => setDraft({...row, name: e.target.value})} />
        <span className="category-preview" style={{background: tone.bg, color: tone.text, borderColor: tone.border}}>{row.icon && <IconGlyph icon={row.icon} />}{clean || original}</span>
      </div>
      {error ? <small role="alert" className="danger">{error}</small> : clean &&
        <small className="muted">일정을 적을 때 끝에 #{clean.replace(/\s/g, '')}{objectParticle(clean)} 붙이면 이 분류로 들어가요.</small>}
      <IconPicker value={row.icon} name={clean} onChange={icon => setDraft({...row, icon})} />
      <div className="category-swatches" role="group" aria-label="분류 색">
        {Object.entries(swatches).map(([label, color]) => <button key={color} type="button" aria-label={label} title={label} style={{background: color}}
          aria-pressed={color.toLowerCase() === row.color.toLowerCase()} onClick={() => setDraft({...row, color})} />)}
        <label>직접 고르기<input type="color" aria-label={original + ' 색'} value={row.color} onChange={e => setDraft({...row, color: e.target.value})} /></label>
      </div>
      {row.key && count > 0 && onItems && <div className="category-move" role="group" aria-label="일정 옮기기">
        <span>이 분류의 일정 {count}개를</span>
        <Select aria-label="옮길 분류" value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">분류 고르기</option>
          {keys.filter(k => k !== row.key).map(k => <option key={k} value={k}>{icons[k] && !icons[k].includes(':') ? icons[k] + ' ' : ''}{name(k)}</option>)}
        </Select>
        <button type="button" className="ghost small" disabled={busy || !target} onClick={() => void move(row.key)}>옮기기</button>
      </div>}
      {moved && <small className="muted" role="status">{moved}</small>}
      <div className="category-actions">
        {defaults && <button className="link" type="button" onClick={() => setDraft({...row, name: row.key, color: defaults, icon: ''})}>처음 상태로</button>}
        {isCustomCategory(row.key) && <button className="link danger" type="button" onClick={() => setRemoving(true)}>분류 지우기</button>}
        <button className="ghost small" type="button" onClick={close}>취소</button>
        <button className="primary small" type="submit" disabled={busy || !clean || !!error}>저장</button>
      </div>
    </form>;
  }

  return <section className="category-settings" aria-labelledby={heading ? 'set-colors' : undefined} aria-label={heading ? undefined : '분류 목록'}>
    <div className="setting-row">
      {heading && <h3 id="set-colors">분류</h3>}
      <div className="row">
        <button className="ghost small" type="button" disabled={busy || !!draft || bulk} onClick={() => setBulk(true)}><Icon name="sliders" size={14} />한 번에 편집</button>
        <button className="ghost small" type="button" disabled={busy || !!draft || bulk} onClick={() => open('')}><Icon name="plus" size={14} />분류 추가</button>
      </div>
    </div>
    <p className="muted">일정을 성격별로 묶는 이름표예요. 이름, 아이콘, 색을 바꾸면 시간표와 할 일, 통계에 바로 반영돼요.</p>
    <p className="muted category-tip">플롭에게 “커피챗 분류 만들어 줘”, “회의록 들어간 일정을 업무로 옮겨 줘”처럼 말해도 돼요.</p>
    {bulk && <BulkEdit items={items} palette={palette} labels={labels} icons={icons} busy={busy} onSave={onSave} onItems={onItems} onClose={() => setBulk(false)} />}
    {draft && !draft.key && edit(draft)}
    {!bulk && <ul className="category-list">{keys.map(key =>
      <li key={key}>{draft?.key === key ? edit(draft) :
        <button type="button" className="category-row" aria-label={name(key) + ' 분류 수정'} disabled={busy || !!draft} onClick={() => open(key)}>
          <i style={{background: palette[key]}} aria-hidden="true" />
          {icons[key] && <IconGlyph icon={icons[key]} className="category-row-icon" />}
          <span>{name(key)}</span>
          <small className="category-count">{counts.get(key) ? `일정 ${counts.get(key)}개` : '비어 있음'}</small>
          <small>편집</small>
        </button>}
      </li>
    )}</ul>}
  </section>;
}
