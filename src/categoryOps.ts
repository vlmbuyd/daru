import {categories, categoryKey, categoryLabel, categoryName, compactCategory, isCategoryIcon, isCustomCategory, type CategoryColors, type Item} from './domain';
import type {CategorySet} from './prefs';
import {iconText, isKnownIcon, type LineIconName} from './lineIcons';

/** Ready colors for new categories, in the order they are offered. */
export const swatches = {
  파랑: categories.공부, 보라: categories.취업, 분홍: '#CE8FAC', 산호색: '#D49280', 노랑: '#B5A465',
  초록: categories.프로젝트, 하늘색: '#6BAED1', 베이지: categories['생활·식사'], 회색: categories.미분류,
};
const swatchColors = Object.values(swatches);

/** Emoji to pick from, after the built-in line icons. */
export const iconChoices = ['☕', '💼', '📚', '💻', '🛠️', '🎯', '👥', '🤝', '🍚', '🏃', '✈️', '🎂', '🏠', '💰', '🏥', '🎵', '🎮', '🛍️', '✍️', '📌'];
/** Words in a category name and the line icon they suggest. */
const iconWords: [RegExp, LineIconName][] = [
  [/커피|카페|티타임/, 'coffee'], [/업무|회사|직장|일감|근무/, 'work'], [/공부|학습|스터디|책|독서|강의/, 'book'],
  [/개발|코딩|코드|프로그래밍/, 'code'], [/프로젝트|사이드/, 'project'], [/취업|채용|면접|지원|목표/, 'target'],
  [/회의|미팅/, 'people'], [/약속|만남|모임|네트워킹|대화|상담/, 'chat'], [/식사|밥|점심|저녁|아침/, 'meal'], [/잠|수면|취침/, 'sleep'],
  [/운동|헬스|러닝|산책|요가/, 'fitness'], [/여행|출장/, 'travel'], [/생일|기념일/, 'cake'], [/집|가족|생활|살림/, 'home'],
  [/돈|가계|재테크|월세|정산/, 'money'], [/병원|건강|치과/, 'health'], [/음악|공연|악기/, 'music'], [/게임/, 'game'],
  [/쇼핑|장보기/, 'shopping'], [/글|블로그|기록|일기/, 'pen'], [/사진|촬영/, 'camera'], [/연애|데이트|가족/, 'heart'],
];
export const iconFor = (name: string) => { const hit = iconWords.find(([re]) => re.test(name)); return hit ? 'line:' + hit[1] : undefined; };

export type CategoryOp = {op: 'create' | 'update' | 'delete'; name: string; new_name?: string; color?: string; icon?: string};
const MAX_OPS = 6;

const clean = (name: string) => name.trim().normalize('NFC').replace(/^['‘“"「『]+|['’”"」』]+$/g, '').trim();
const nameError = (name: string) => !name ? '분류 이름이 비어 있어요.' : name.length > 32 ? '분류 이름은 32자까지 쓸 수 있어요.'
  : /#/.test(name) ? '분류 이름에 #은 쓸 수 없어요.' : '';

/** The category key a person or a model named, by its shown name or a built-in name. */
export function findCategory(set: CategorySet, name: string) {
  const wanted = compactCategory(clean(name));
  if (!wanted) return undefined;
  const keys = Object.keys(set.palette);
  return keys.find(k => compactCategory(categoryLabel(k, set.categoryLabels)) === wanted)
    ?? keys.find(k => !isCustomCategory(k) && compactCategory(k) === wanted);
}

const describe = (set: CategorySet, key: string) => { const icon = set.categoryIcons[key]; return [icon && !icon.includes(':') ? icon : '', categoryLabel(key, set.categoryLabels)].filter(Boolean).join(' '); };

export function nextColor(palette: CategoryColors) {
  const used = new Set(Object.values(palette).map(c => c.toLowerCase()));
  return swatchColors.find(c => !used.has(c.toLowerCase())) ?? swatchColors[Object.keys(palette).length % swatchColors.length];
}

/**
 * Applies category changes in order. Nothing is applied when one of them is invalid.
 * `names` maps every new or renamed name to its key, so record changes in the same turn can use it.
 */
export function applyCategoryOps(set: CategorySet, ops: CategoryOp[]): {set: CategorySet; lines: string[]; names: Map<string, string>; removed: string[]} | {error: string} {
  if (!Array.isArray(ops) || !ops.length) return {error: '바꿀 분류가 없어요.'};
  if (ops.length > MAX_OPS) return {error: `분류는 한 번에 ${MAX_OPS}개까지 바꿀 수 있어요.`};
  const next: CategorySet = {palette: {...set.palette}, categoryLabels: {...set.categoryLabels}, categoryIcons: {...set.categoryIcons}};
  const lines: string[] = [], names = new Map<string, string>(), removed: string[] = [];
  const taken = (name: string, except?: string) => Object.keys(next.palette).some(k => k !== except && compactCategory(categoryLabel(k, next.categoryLabels)) === compactCategory(name));
  for (const op of ops) {
    if (!op || typeof op !== 'object' || typeof op.name !== 'string') return {error: '분류 변경 내용을 읽지 못했어요.'};
    if (op.color !== undefined && (typeof op.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(op.color))) return {error: '분류 색은 #RRGGBB 형식이어야 해요.'};
    if (op.icon !== undefined && op.icon !== '' && (!isCategoryIcon(op.icon) || !isKnownIcon(op.icon))) return {error: '아이콘은 기본 아이콘, 이모지 하나, 새로 그린 선 아이콘 중 하나로 골라 주세요.'};
    if (op.op === 'create') {
      const name = clean(op.name);
      const error = nameError(name);
      if (error) return {error};
      if (taken(name)) return {error: `‘${name}’ 분류는 이미 있어요.`};
      const key = 'custom:' + crypto.randomUUID();
      next.palette[key] = op.color ?? nextColor(next.palette);
      next.categoryLabels[key] = name;
      if (op.icon) next.categoryIcons[key] = op.icon;
      names.set(name, key);
      lines.push('분류 추가 · ' + describe(next, key) + (op.icon && op.icon.includes(':') ? ' · ' + iconText(op.icon) : ''));
      continue;
    }
    const key = findCategory(next, op.name);
    if (!key) return {error: `‘${clean(op.name)}’ 분류를 찾지 못했어요.`};
    const before = describe(next, key);
    if (op.op === 'delete') {
      if (!isCustomCategory(key)) return {error: '기본 분류는 지울 수 없어요. 이름과 아이콘은 바꿀 수 있어요.'};
      delete next.palette[key];
      delete next.categoryLabels[key];
      delete next.categoryIcons[key];
      removed.push(key);
      lines.push('분류 삭제 · ' + before);
      continue;
    }
    if (op.op !== 'update') return {error: '분류 변경 내용을 읽지 못했어요.'};
    const parts: string[] = [];
    if (op.new_name !== undefined) {
      const name = clean(op.new_name);
      const error = typeof op.new_name === 'string' ? nameError(name) : '분류 이름을 읽지 못했어요.';
      if (error) return {error};
      if (taken(name, key)) return {error: `‘${name}’ 분류는 이미 있어요.`};
      if (name !== categoryLabel(key, next.categoryLabels)) {
        if (name === key) delete next.categoryLabels[key];
        else next.categoryLabels[key] = name;
        parts.push('이름 → ' + name);
      }
      names.set(name, key);
    }
    if (op.color && op.color.toLowerCase() !== next.palette[key]?.toLowerCase()) { next.palette[key] = op.color; parts.push('색 변경'); }
    if (op.icon !== undefined && op.icon !== (next.categoryIcons[key] ?? '')) {
      if (op.icon) next.categoryIcons[key] = op.icon;
      else delete next.categoryIcons[key];
      parts.push(op.icon ? '아이콘 → ' + iconText(op.icon) : '아이콘 없앰');
    }
    if (!parts.length) continue;
    lines.push(`분류 수정 · ${before} · ${parts.join(', ')}`);
  }
  if (!lines.length) return {error: '이미 그렇게 되어 있어요.'};
  return {set: next, lines, names, removed};
}

/** Moves records into another category; read-only calendar copies stay as they are. */
export function moveToCategory(items: Item[], palette: CategoryColors, to: string, match: (x: Item) => boolean) {
  const stamp = new Date().toISOString();
  const previous: Item[] = [];
  const next = items.map(x => {
    if (x.google?.readOnly || !match(x) || categoryKey(x.category, palette) === to) return x;
    previous.push(x);
    return {...x, category: to, updatedAt: stamp};
  });
  return {next, previous};
}

/** Reads the optional "categories" list of a model reply. */
export function readCategoryOps(reply: string): CategoryOp[] | undefined {
  try {
    const value = JSON.parse(reply.trim().replace(/^\x60\x60\x60(?:json)?\s*/, '').replace(/\s*\x60\x60\x60$/, ''));
    return Array.isArray(value?.categories) && value.categories.length ? value.categories : undefined;
  } catch { return undefined; }
}

// ---------------------------------------------------------------------------
// Plain sentences Daru understands without a model
// ---------------------------------------------------------------------------

const C = '(?:분류|카테고리)';
const DO = '(?:해\\s*줘|해\\s*주세요|해\\s*줄래|해요|하자|해)?';
const VERB_ADD = '(?:추가|만들|생성|새로\\s*만들)';
const VERB_CHANGE = '(?:바꿔|바꾸|변경|수정|고쳐|설정|넣어|달아|붙여|해\\s*줘|해)';
const VERB_MOVE = '(?:옮겨|옮기|이동|바꿔|바꾸|변경|넣어)';
const emojiIn = (text: string) => text.match(/(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|⃣|\p{Emoji_Modifier}|‍\p{Extended_Pictographic})*/u)?.[0];
const colorWords: [RegExp, string][] = Object.entries(swatches).map(([word, color]) => [new RegExp(word === '하늘색' ? '하늘' : word.replace('색', '')), color]);

export type CategoryMove = {to: string; from?: string; keyword?: string};
export type CategoryCommand = {ops?: CategoryOp[]; move?: CategoryMove; note?: string; reply?: undefined} | {reply: string};

const strip = (s: string) => clean(clean(s).replace(/(?:이라는|라는)$/, ''));

/** Category requests in everyday words: add, rename, icon, color, delete, move and split. */
export function categoryCommand(input: string, set: CategorySet): CategoryCommand | undefined {
  const text = input.trim().replace(/[.!?~]+$/, '');
  if (!new RegExp(C).test(text) && !/(?:들어간|포함된|들어 있는)\s*(?:일정|할\s*일|항목)/.test(text)) return undefined;
  const emoji = emojiIn(text);
  const wantsIcon = /아이콘|이모지/.test(text);
  const iconOf = (name: string) => emoji ?? (wantsIcon ? iconFor(name) : undefined);

  // 프로젝트를 프로젝트와 업무로 나눠 줘
  const split = text.match(/([^\s,]+?)(?:와|과|랑|하고)\s*([^\s,]+?)(?:으로|로)\s*(?:나눠|나누|분리|쪼개)/);
  if (split) {
    const parts = [split[1], split[2]].map(strip);
    const ops: CategoryOp[] = parts.filter(p => !findCategory(set, p)).map(name => ({op: 'create', name, ...(iconFor(name) ? {icon: iconFor(name)} : {})}));
    const made = ops.map(o => `‘${o.name}’`).join(', ');
    const note = `${made ? made + ' 분류를 만들었어요. ' : ''}어떤 일정이 어디에 맞는지는 제목을 읽고 판단해야 해요. 대화 모델을 ChatGPT나 Claude로 바꾸면 다루가 나눠 드려요. 직접 옮기려면 “‘회의록’ 들어간 일정을 ${parts[1]}로 옮겨 줘”처럼 말해 주세요.`;
    return ops.length ? {ops, note} : {reply: note};
  }

  // ‘커피챗’ 들어간 일정을 커피챗으로 옮겨 줘
  const keyword = text.match(new RegExp(`^['‘"“]?(.+?)['’"”]?\\s*(?:이|가)?\\s*(?:들어간|포함된|들어 있는)\\s*(?:일정|할\\s*일|항목)(?:들)?(?:을|를|은|는)?\\s*(?:모두\\s*|전부\\s*|다\\s*)?(.+?)\\s*${C}?\\s*(?:으로|로|에)\\s*${VERB_MOVE}`));
  if (keyword) return {move: {to: strip(keyword[2]), keyword: clean(keyword[1])}};

  // 프로젝트 분류 일정을 업무로 옮겨 줘
  const move = text.match(new RegExp(`^(.+?)\\s*${C}(?:에\\s*있는|에\\s*속한|의)?\\s*(?:일정|할\\s*일|항목)(?:들)?(?:을|를)?\\s*(?:모두\\s*|전부\\s*|다\\s*)?(.+?)\\s*${C}?\\s*(?:으로|로|에)\\s*${VERB_MOVE}`));
  if (move) return {move: {from: strip(move[1]), to: strip(move[2])}};

  // 커피챗 분류 아이콘을 ☕로 바꿔 줘 / 커피챗 분류에 관련 아이콘 넣어 줘
  const icon = text.match(new RegExp(`^(.+?)\\s*${C}(?:의|에|에도)?\\s*(?:관련(?:된)?\\s*|어울리는\\s*|맞는\\s*)?(?:아이콘|이모지)`));
  if (icon && !new RegExp(VERB_ADD + '|' + VERB_CHANGE).test(text.slice(0, icon.index! + icon[1].length))) {
    const name = strip(icon[1]);
    const key = findCategory(set, name);
    if (key && /(?:없애|지워|빼|삭제)/.test(text)) return {ops: [{op: 'update', name, icon: ''}]};
    if (key) {
      const chosen = emoji ?? iconFor(text.slice(icon.index! + icon[0].length)) ?? iconFor(name);
      return chosen ? {ops: [{op: 'update', name, icon: chosen}]} : {reply: `‘${name}’에 어울리는 아이콘을 고르지 못했어요. “${name} 분류 아이콘을 ☕로 바꿔 줘”처럼 이모지를 함께 적어 주세요.`};
    }
  }

  // 커피챗 분류 추가해 줘 (아이콘도)
  const add = text.match(new RegExp(`^(.+?)\\s*${C}(?:를|을|도|하나)?\\s*(?:하나\\s*)?${VERB_ADD}`))
    ?? text.match(new RegExp(`^(?:새\\s*)?${C}(?:에|로|를|을)?\\s*(.+?)(?:을|를)?\\s*${VERB_ADD}`));
  if (add) {
    const name = strip(add[1].replace(/^(?:새로운?|새)\s*/, '').replace(new RegExp(`\\s*(?:아이콘|이모지).*$`), '').replace(/\p{Extended_Pictographic}️?/gu, ''));
    if (findCategory(set, name)) {
      const chosen = iconOf(name);
      return chosen ? {ops: [{op: 'update', name, icon: chosen}]} : {reply: `‘${name}’ 분류는 이미 있어요.`};
    }
    const chosen = iconOf(name);
    return {ops: [{op: 'create', name, ...(chosen ? {icon: chosen} : {})}]};
  }

  // 커피챗 분류 지워 줘
  const remove = text.match(new RegExp(`^(.+?)\\s*${C}(?:를|을|는|은)?\\s*(?:삭제|지워|지우|없애)`));
  if (remove) return {ops: [{op: 'delete', name: strip(remove[1])}]};

  // 프로젝트 분류 이름을 업무로 바꿔 줘 / 프로젝트 분류 색을 파랑으로
  const change = text.match(new RegExp(`^(.+?)\\s*${C}(?:의)?\\s*(이름|색|색깔|컬러)?(?:을|를|은|는)?\\s*(.+?)(?:으로|로)\\s*${VERB_CHANGE}`));
  if (change) {
    const name = strip(change[1]);
    const value = strip(change[3]);
    if (/색|컬러/.test(change[2] ?? '')) {
      const hex = value.match(/#[0-9a-fA-F]{6}/)?.[0] ?? colorWords.find(([re]) => re.test(value))?.[1];
      return hex ? {ops: [{op: 'update', name, color: hex}]} : {reply: `색은 ${Object.keys(swatches).join(', ')} 중에서 골라 주세요.`};
    }
    return {ops: [{op: 'update', name, new_name: value}]};
  }
  return undefined;
}

/** Resolves a move request to a key and the records it covers. */
export function resolveMove(set: CategorySet, move: CategoryMove): {error: string} | {to: string; match: (x: Item) => boolean; label: string} {
  const to = findCategory(set, move.to);
  if (!to) return {error: `‘${move.to}’ 분류를 찾지 못했어요. “${move.to} 분류 추가해 줘”라고 먼저 말해 주세요.`};
  if (move.from) {
    const from = findCategory(set, move.from);
    if (!from) return {error: `‘${move.from}’ 분류를 찾지 못했어요.`};
    if (from === to) return {error: '같은 분류로는 옮길 수 없어요.'};
    return {to, match: (x: Item) => categoryKey(x.category, set.palette) === from, label: categoryLabel(from, set.categoryLabels) + ' 분류의 일정'};
  }
  const word = compactCategory(move.keyword ?? '');
  if (!word) return {error: '옮길 일정을 찾을 단어를 알려 주세요.'};
  return {to, match: (x: Item) => compactCategory(x.title).includes(word), label: `‘${move.keyword}’가 들어간 일정`};
}

export const categoryOf = (x: Item, palette: CategoryColors) => categoryKey(categoryName(x.category), palette);
