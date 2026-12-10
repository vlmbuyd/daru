import {blank, isBirthday, validDate, type Item} from './domain';
export {isBirthday} from './domain';

export function inYear(date: string, year: number) {
  const same = String(year).padStart(4, '0') + date.slice(4);
  return same.endsWith('-02-29') && !validDate(same) ? same.slice(0, 8) + '28' : same;
}

export function nextBirthday(x: Item, day: string) {
  const year = Number(day.slice(0, 4));
  const date = inYear(x.date, year);
  return date >= day ? date : inYear(x.date, year + 1);
}

export function birthdayList(items: Item[], day: string) {
  return items.filter(isBirthday).map(item => {
    const date = nextBirthday(item, day);
    return {item, date, days: Math.round((Date.parse(date) - Date.parse(day)) / 86400000)};
  }).sort((a, b) => a.days - b.days || a.item.title.localeCompare(b.item.title, 'ko'));
}

/** Only for bounded read-only views. Persist and edit the original record by id. */
export function birthdaysNear(items: Item[], focus: string) {
  const year = Number(focus.slice(0, 4));
  const month = Number(focus.slice(5, 7));
  return items.map(x => {
    if (!isBirthday(x)) return x;
    const diff = Number(x.date.slice(5, 7)) - month;
    const date = inYear(x.date, year + (diff > 6 ? -1 : diff < -6 ? 1 : 0));
    return {...x, date, done: false};
  });
}

export type AnnualKind = '생일' | '생신' | '기념일' | '직접 입력';
export const ANNUAL_KINDS: AnnualKind[] = ['생일', '생신', '기념일', '직접 입력'];

/** What a saved day was made as, so the form opens the same way. */
export function annualParts(item?: Item): {name: string; kind: AnnualKind} {
  const title = item?.title.trim() ?? '';
  const birth = title.match(/^(.+?)\s*(생일|생신)$/);
  if (birth) return {name: birth[1], kind: birth[2] as AnnualKind};
  const anniversary = title.match(/^(.+?)\s+기념일$/);
  if (anniversary) return {name: anniversary[1], kind: '기념일'};
  return {name: title, kind: item ? '직접 입력' : '생일'};
}

export function annualTitle(name: string, kind: AnnualKind) {
  const clean = name.trim().replace(/\s*(생일|생신)$/, '').trim().normalize('NFC');
  if (kind === '생일' || kind === '생신') return clean + ' ' + kind;
  if (kind === '기념일') return /기념일$/.test(clean) ? clean : clean + ' 기념일';
  return clean;
}

/** A day that comes back every year. Birthdays keep their old shape; others carry the yearly flag. */
export function annualItem(name: string, kind: AnnualKind, date: string, items: Item[], before?: Item) {
  const title = annualTitle(name, kind);
  if (!title.trim() || !validDate(date)) throw Error('이름과 날짜를 확인해 주세요.');
  const item: Item = {...(before ?? blank(date)), date, title, kind: 'event', time: '', category: before?.category || '개인 약속',
    yearly: true, updatedAt: new Date().toISOString()};
  if (!isBirthday(item)) throw Error('이름만 입력해 주세요.');
  if (items.some(x => x.id !== item.id && isBirthday(x) && x.date.slice(5) === date.slice(5) &&
    x.title.normalize('NFC') === title)) throw Error('같은 이름과 날짜로 등록한 날이 있어요.');
  return item;
}

export function birthdayItem(name: string, suffix: '생일' | '생신', date: string, items: Item[], before?: Item) {
  const clean = name.trim().replace(/\s*(생일|생신)$/, '').trim().normalize('NFC');
  if (!clean || !validDate(date)) throw Error('이름과 생일을 확인해 주세요.');
  const title = clean + ' ' + suffix;
  const item: Item = {...(before ?? blank(date)), date, title, kind: 'event', time: '', category: before?.category || '개인 약속',
    updatedAt: new Date().toISOString()};
  if (!isBirthday(item)) throw Error('이름만 입력해 주세요.');
  if (items.some(x => x.id !== item.id && isBirthday(x) && x.date.slice(5) === date.slice(5) &&
    x.title.replace(/\s*(생일|생신)$/, '').normalize('NFC') === clean)) throw Error('같은 이름과 날짜로 등록한 생일이 있어요.');
  return item;
}
